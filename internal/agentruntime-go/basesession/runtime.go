package basesession

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/clockutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/uuidutil"
)

const (
	defaultTurnMaxModelOperations = 1024
	defaultTurnMaxToolAttempts    = 64
	maxTurnMaxModelOperations     = 2048
	maxTurnMaxToolAttempts        = 1024
	skillSessionCloseTimeout      = 60 * time.Second
)

var (
	ErrRuntimeClosed          = errors.New("base session runtime is closed")
	ErrSessionNotFound        = errors.New("session not found")
	ErrTurnNotFound           = errors.New("turn not found")
	ErrModelOperationNotFound = errors.New("model operation not found")
	ErrCommandIDConflict      = errors.New("command ID was reused with a different payload")
	ErrCommandInProgress      = errors.New("command ID is already being processed")
)

type waitReference struct {
	ExecutorReference string
}

type workKind string

const (
	workModel        workKind = "model"
	workToolEvaluate workKind = "toolEvaluate"
	workToolExecute  workKind = "toolExecute"
	workResolveWait  workKind = "resolveWait"
	workExpireWait   workKind = "expireWait"
	workCloseSkill   workKind = "closeSkill"
)

type runtimeWork struct {
	Kind                 workKind
	SessionID            SessionID
	TurnID               TurnID
	OperationID          ModelOperationID
	ToolCallID           ToolCallID
	WaitID               WaitID
	Automatic            bool
	Resolution           WaitResolution
	Input                jsonutil.CanonicalValue
	WaitExpiryGeneration uint64
	SkillID              string
}

type runtimeEffects struct {
	events          []RuntimeEvent
	checkpoints     []CheckpointView
	work            []runtimeWork
	cancels         []context.CancelFunc
	deletedSessions []SessionTombstone
}

type RuntimeOption func(*Runtime) error

func WithDriver(driver ExecutionDriver) RuntimeOption {
	return func(runtime *Runtime) error {
		if driver == nil {
			return errors.New("base session runtime driver is nil")
		}
		if driver.Kind() == "" {
			return errors.New("base session runtime driver kind is empty")
		}
		runtime.drivers[driver.Kind()] = driver
		return nil
	}
}

type Runtime struct {
	mu sync.RWMutex

	commitMu       sync.Mutex
	pendingEffects []runtimeEffects

	deps RuntimeDependencies

	sessions          map[SessionID]*Session
	turnToSession     map[TurnID]SessionID
	retiredSessionIDs map[SessionID]struct{}

	drivers map[string]ExecutionDriver

	commandRecords                   map[CommandID]CommandRecord
	commandReservations              map[CommandID]string
	pendingCommandCommits            map[SessionID]map[CommandID]struct{}
	continuationPreparationTemplates map[TurnID]OperationPreparation
	preparedOperationReuses          map[ModelOperationID]OperationPreparation
	sessionSequences                 map[SessionID]uint64
	waitReferences                   map[WaitID]waitReference
	waitExpirers                     map[WaitID]context.CancelFunc
	waitExpiryGenerations            map[WaitID]uint64
	directToolPending                map[DirectToolInvocationID]directToolPending
	waitExpirySequence               uint64
	cancels                          map[string]context.CancelFunc

	subscribers      map[uint64]chan RuntimeEvent
	nextSubscriberID uint64

	lifecycleCtx    context.Context
	lifecycleCancel context.CancelFunc

	closed bool

	effectMu      sync.Mutex
	effectWG      sync.WaitGroup
	effectClosing bool
}

func NewRuntime(
	dependencies RuntimeDependencies,
	options ...RuntimeOption,
) (*Runtime, error) {
	switch {
	case dependencies.Preparation == nil:
		return nil, errors.New("base session runtime requires a submission preparer")
	case dependencies.Operations == nil:
		return nil, errors.New("base session runtime requires an operation preparer")
	case dependencies.Templates == nil:
		return nil, errors.New("base session runtime requires a user-message Skill template preparer")
	case dependencies.Model == nil:
		return nil, errors.New("base session runtime requires a model executor")
	case dependencies.Tools == nil:
		return nil, errors.New("base session runtime requires a Tool executor")
	case dependencies.Skills == nil:
		return nil, errors.New("base session runtime requires a Skill session controller")
	case dependencies.Apps == nil:
		return nil, errors.New("base session runtime requires an App executor")
	case dependencies.Diagnostics == nil:
		return nil, errors.New("base session runtime requires a diagnostic sink")
	case dependencies.Attachments == nil:
		return nil, errors.New("base session runtime requires an attachment preparer")
	}

	lifecycleCtx, lifecycleCancel := context.WithCancel(context.Background())

	runtime := &Runtime{
		deps:                             dependencies,
		sessions:                         make(map[SessionID]*Session),
		turnToSession:                    make(map[TurnID]SessionID),
		retiredSessionIDs:                make(map[SessionID]struct{}),
		drivers:                          make(map[string]ExecutionDriver),
		commandRecords:                   make(map[CommandID]CommandRecord),
		commandReservations:              make(map[CommandID]string),
		pendingCommandCommits:            make(map[SessionID]map[CommandID]struct{}),
		continuationPreparationTemplates: make(map[TurnID]OperationPreparation),
		preparedOperationReuses:          make(map[ModelOperationID]OperationPreparation),
		sessionSequences:                 make(map[SessionID]uint64),
		waitReferences:                   make(map[WaitID]waitReference),
		waitExpirers:                     make(map[WaitID]context.CancelFunc),
		waitExpiryGenerations:            make(map[WaitID]uint64),
		directToolPending:                make(map[DirectToolInvocationID]directToolPending),
		cancels:                          make(map[string]context.CancelFunc),

		subscribers:     make(map[uint64]chan RuntimeEvent),
		lifecycleCtx:    lifecycleCtx,
		lifecycleCancel: lifecycleCancel,
	}

	runtime.drivers[SequentialChatDriverKind] = NewSequentialChatDriver()
	runtime.drivers[SingleModelDriverKind] = NewSingleModelDriver()

	for _, option := range options {
		if option == nil {
			continue
		}
		if err := option(runtime); err != nil {
			return nil, err
		}
	}

	return runtime, nil
}

func (r *Runtime) Restore(ctx context.Context) error {
	if r.deps.Recovery == nil {
		return nil
	}
	return r.deps.Recovery.Restore(ctx, runtimeRestorer{runtime: r})
}

// PrepareInvocationConfiguration applies the Base-owned configuration
// preparation path without admitting a message or a Turn. WorkflowSession uses
// this for direct-only submissions. Foreground submissions obtain the same
// prepared configuration from PrepareConversationInput.
func (r *Runtime) PrepareInvocationConfiguration(
	ctx context.Context,
	sessionID SessionID,
	defaults SessionConfiguration,
) (SessionConfiguration, error) {
	if r == nil {
		return SessionConfiguration{}, ErrRuntimeClosed
	}

	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return SessionConfiguration{}, ErrRuntimeClosed
	}
	if r.sessions[sessionID] == nil {
		r.mu.RUnlock()
		return SessionConfiguration{}, ErrSessionNotFound
	}
	r.mu.RUnlock()

	return r.prepareConfiguration(ctx, sessionID, defaults)
}

// PrepareWorkflowAttachmentHandles captures request-owned attachment sources
// for one Workflow data destination. Durable Workflow state receives only the
// returned immutable handles.
func (r *Runtime) PrepareWorkflowAttachmentHandles(
	ctx context.Context,
	request WorkflowAttachmentPreparationRequest,
) ([]attachmentRuntime.AttachmentHandle, error) {
	if r == nil {
		return nil, ErrRuntimeClosed
	}
	if err := ValidateID("workflow attachment owner id", request.OwnerID); err != nil {
		return nil, err
	}

	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return nil, ErrRuntimeClosed
	}
	if r.sessions[request.SessionID] == nil {
		r.mu.RUnlock()
		return nil, ErrSessionNotFound
	}
	createdAt := r.now()
	r.mu.RUnlock()

	output := request.Attachments
	for index := range output {
		if err := output[index].Validate(); err != nil {
			return nil, err
		}
	}
	if len(request.AttachmentReferences) == 0 {
		return output, nil
	}

	references, err := r.prepareAttachments(
		ctx,
		attachmentRuntime.AttachmentStorageOwner{
			Namespace: "workflow-data",
			ParentID:  string(request.SessionID),
			ItemID:    request.OwnerID,
			CreatedAt: createdAt,
		},
		request.AttachmentReferences,
	)
	if err != nil {
		return nil, err
	}
	for index := range references {
		if references[index].Handle == nil {
			return nil, errors.New(
				"prepared workflow attachment has no immutable handle",
			)
		}
		if err := references[index].Handle.Validate(); err != nil {
			return nil, err
		}
		output = append(output, *references[index].Handle)
	}
	return output, nil
}

// ReadAttachmentContent returns content from the immutable attachment snapshot
// store. It does not refresh mutable source content and does not publish an
// event or modify Session state.
func (r *Runtime) ReadAttachmentContent(
	ctx context.Context,
	request AttachmentContentReadRequest,
) (AttachmentContentReadResult, error) {
	if r == nil {
		return AttachmentContentReadResult{}, ErrRuntimeClosed
	}

	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return AttachmentContentReadResult{}, ErrRuntimeClosed
	}
	attachments := r.deps.Attachments
	r.mu.RUnlock()

	content, err := attachments.ReadAttachmentContent(
		ctx,
		request.Handle,
	)
	if err != nil {
		return AttachmentContentReadResult{}, err
	}
	return AttachmentContentReadResult{
		Handle:  request.Handle,
		Content: content,
	}, nil
}

func (r *Runtime) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request UserMessageSkillTemplatePreparationRequest,
) (UserMessageSkillTemplateResult, error) {
	if r.deps.Templates == nil {
		return UserMessageSkillTemplateResult{}, errors.New("no template engine available")
	}
	return r.deps.Templates.PrepareUserMessageSkillTemplate(ctx, request)
}

func (r *Runtime) PreviewInstructionSkill(
	ctx context.Context,
	request InstructionSkillPreviewRequest,
) (InstructionSkillPreviewResult, error) {
	if r.deps.InstructionSkills == nil {
		return InstructionSkillPreviewResult{}, errors.New("no instruction Skill previewer is available")
	}
	return r.deps.InstructionSkills.PreviewInstructionSkill(ctx, request)
}

func (r *Runtime) Close() {
	if r == nil {
		return
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	r.closed = true

	cancels := make([]context.CancelFunc, 0, len(r.cancels))
	for _, cancel := range r.cancels {
		cancels = append(cancels, cancel)
	}
	clear(r.cancels)

	waitCancels := make([]context.CancelFunc, 0, len(r.waitExpirers))
	for _, cancel := range r.waitExpirers {
		waitCancels = append(waitCancels, cancel)
	}
	clear(r.waitExpirers)
	clear(r.waitReferences)
	clear(r.waitExpiryGenerations)
	clear(r.continuationPreparationTemplates)
	clear(r.preparedOperationReuses)
	for _, pending := range r.directToolPending {
		if pending.expiryTimer != nil {
			pending.expiryTimer.Stop()
		}
	}
	clear(r.directToolPending)

	skillClosures := make([]runtimeWork, 0)
	for _, sessionValue := range r.sessions {
		if sessionValue == nil {
			continue
		}
		for index := range sessionValue.Turns {
			turn := &sessionValue.Turns[index]
			if turn.SkillState.ID == "" {
				continue
			}
			skillClosures = append(skillClosures, runtimeWork{
				Kind:      workCloseSkill,
				SessionID: sessionValue.ID,
				TurnID:    turn.ID,
				SkillID:   turn.SkillState.ID,
			})
			turn.SkillState.ID = ""
		}
	}

	lifecycleCancel := r.lifecycleCancel
	r.lifecycleCancel = nil

	subscribers := r.subscribers
	r.subscribers = make(map[uint64]chan RuntimeEvent)
	r.mu.Unlock()

	r.effectMu.Lock()
	r.effectClosing = true
	r.effectMu.Unlock()

	if lifecycleCancel != nil {
		lifecycleCancel()
	}
	for _, cancel := range cancels {
		cancel()
	}
	for _, cancel := range waitCancels {
		cancel()
	}

	r.effectWG.Wait()

	for _, closeWork := range skillClosures {
		closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		r.closeSkillSession(closeCtx, closeWork.SkillID, closeWork.SessionID, closeWork.TurnID)
		cancel()
	}

	for _, subscriber := range subscribers {
		close(subscriber)
	}
}

func (r *Runtime) Subscribe(buffer int) (events <-chan RuntimeEvent, unsubscribe func()) {
	if buffer < 1 {
		buffer = 64
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	channel := make(chan RuntimeEvent, buffer)
	if r.closed {
		close(channel)
		return channel, func() {}
	}

	r.nextSubscriberID++
	id := r.nextSubscriberID
	r.subscribers[id] = channel

	return channel, func() {
		r.mu.Lock()
		current, found := r.subscribers[id]
		if found {
			delete(r.subscribers, id)
			close(current)
		}
		r.mu.Unlock()
	}
}

func (r *Runtime) GetSession(_ context.Context, id SessionID) (Session, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	sessionValue := r.sessions[id]
	if sessionValue == nil {
		return Session{}, ErrSessionNotFound
	}
	return CloneSession(*sessionValue), nil
}

// GetSessionAvailability distinguishes a durable Base tombstone from a
// currently unavailable Session without exposing Store implementation types.
func (r *Runtime) GetSessionAvailability(
	_ context.Context,
	id SessionID,
) (SessionAvailability, error) {
	if r == nil {
		return SessionAvailabilityUnavailable, ErrRuntimeClosed
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return SessionAvailabilityUnavailable, ErrRuntimeClosed
	}
	if r.sessions[id] != nil {
		return SessionAvailabilityAvailable, nil
	}
	if _, retired := r.retiredSessionIDs[id]; retired {
		return SessionAvailabilityDeleted, nil
	}
	return SessionAvailabilityUnavailable, nil
}

// FindCommandReceipt reads a durable command record before an application
// service resolves current source state. The caller still invokes the command
// when it needs duplicate checkpoint visibility to be re-established.
func (r *Runtime) FindCommandReceipt(
	_ context.Context,
	meta CommandMeta,
	payload any,
) (*CommandReceipt, bool, error) {
	if meta.ID == "" {
		return nil, false, errors.New("command ID is required")
	}
	fingerprint, err := CommandFingerprint(payload)
	if err != nil {
		return nil, false, err
	}

	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return nil, false, ErrRuntimeClosed
	}
	record, found := r.commandRecords[meta.ID]
	if !found {
		return nil, false, nil
	}
	if record.Fingerprint != fingerprint {
		return nil, false, ErrCommandIDConflict
	}
	receipt := jsonutil.CloneJSONInValue(record.Receipt)
	receipt.Duplicate = true
	return &receipt, true, nil
}

func (r *Runtime) GetCommandReceipt(
	_ context.Context,
	id CommandID,
) (*CommandReceipt, error) {
	if r == nil {
		return nil, ErrRuntimeClosed
	}

	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return nil, ErrRuntimeClosed
	}
	record, found := r.commandRecords[id]
	if !found {
		return nil, errors.New("base command receipt is unavailable")
	}
	receipt := jsonutil.CloneJSONInValue(record.Receipt)
	return &receipt, nil
}

// SharedToolExecutor returns the BaseSession-composed Tool executor. Workflow
// direct Tool nodes use this same domain adapter and retain only graph-owned
// scheduling state.
func (r *Runtime) SharedToolExecutor() ToolExecutor {
	if r == nil {
		return nil
	}
	return r.deps.Tools
}

// SharedDirectToolService returns the session-free direct Tool service
// composed with this runtime. It owns no Session aggregate state. User direct
// requests and Workflow direct Tool WorkItems use it through their own
// lifecycle owners.
func (r *Runtime) SharedDirectToolService() DirectToolService {
	if r == nil {
		return nil
	}
	return r.deps.DirectTools
}

func (r *Runtime) GetSessionSnapshot(_ context.Context, id SessionID) (SessionSnapshot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	sessionValue := r.sessions[id]
	if sessionValue == nil {
		return SessionSnapshot{}, ErrSessionNotFound
	}
	snapshot := BuildSessionSnapshot(*sessionValue)
	snapshot.Sequence = r.sessionSequences[id]
	return snapshot, nil
}

func (r *Runtime) GetTurnSnapshot(_ context.Context, id TurnID) (TurnSnapshot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	sessionID, found := r.turnToSession[id]
	if !found {
		return TurnSnapshot{}, ErrTurnNotFound
	}
	sessionValue := r.sessions[sessionID]
	if sessionValue == nil {
		return TurnSnapshot{}, ErrSessionNotFound
	}
	return BuildTurnSnapshot(*sessionValue, id)
}

// GetRecordedModelOperationFacts returns only the safe operation inspection
// projection. Callers that need message details should use this instead of
// depending on the broader raw Turn snapshot shape.
func (r *Runtime) GetRecordedModelOperationFacts(
	_ context.Context,
	turnID TurnID,
	operationID ModelOperationID,
) (RecordedModelOperationFacts, error) {
	if r == nil {
		return RecordedModelOperationFacts{}, ErrRuntimeClosed
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return RecordedModelOperationFacts{}, ErrRuntimeClosed
	}
	sessionID, found := r.turnToSession[turnID]
	if !found {
		return RecordedModelOperationFacts{}, ErrTurnNotFound
	}
	sessionValue := r.sessions[sessionID]
	if sessionValue == nil {
		return RecordedModelOperationFacts{}, ErrSessionNotFound
	}
	turn := findTurn(sessionValue, turnID)
	if turn == nil {
		return RecordedModelOperationFacts{}, ErrTurnNotFound
	}
	operation := findModelOperation(turn, operationID)
	if operation == nil {
		return RecordedModelOperationFacts{}, ErrModelOperationNotFound
	}
	return BuildRecordedModelOperationFacts(*operation), nil
}

func (r *Runtime) ListSessions(_ context.Context) ([]SessionListItem, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	output := make([]SessionListItem, 0, len(r.sessions))
	for _, sessionValue := range r.sessions {
		output = append(output, BuildSessionListItem(*sessionValue))
	}

	sort.Slice(output, func(left, right int) bool {
		if !output[left].UpdatedAt.Equal(output[right].UpdatedAt) {
			return output[left].UpdatedAt.After(output[right].UpdatedAt)
		}
		return output[left].ID < output[right].ID
	})

	return output, nil
}

func (r *Runtime) now() time.Time {
	if r.deps.Clock != nil {
		return clockutil.NowUTC(r.deps.Clock)
	}
	return clockutil.System{}.Now()
}

func (r *Runtime) newID() string {
	if r.deps.IDs != nil {
		return r.deps.IDs.NewID()
	}
	return uuidutil.NewUUIDv7()
}

func (r *Runtime) sessionAndTurnLocked(sessionID SessionID, turnID TurnID) (*Session, *Turn, error) {
	sessionValue := r.sessions[sessionID]
	if sessionValue == nil {
		return nil, nil, ErrSessionNotFound
	}
	turn := findTurn(sessionValue, turnID)
	if turn == nil || turn.SessionID != sessionID {
		return nil, nil, ErrTurnNotFound
	}
	return sessionValue, turn, nil
}

func findTurn(sessionValue *Session, turnID TurnID) *Turn {
	if sessionValue == nil {
		return nil
	}
	for index := range sessionValue.Turns {
		if sessionValue.Turns[index].ID == turnID {
			return &sessionValue.Turns[index]
		}
	}
	return nil
}

func (r *Runtime) touchSessionLocked(sessionValue *Session) {
	if sessionValue == nil {
		return
	}
	sessionValue.Revision++
	sessionValue.UpdatedAt = r.now()
}

func (r *Runtime) touchTurnLocked(sessionValue *Session, turn *Turn) {
	r.touchSessionLocked(sessionValue)
	turn.Revision++
	turn.UpdatedAt = sessionValue.UpdatedAt
}

func (r *Runtime) recordSessionEventLocked(
	effects *runtimeEffects,
	sessionValue *Session,
	commandID CommandID,
	kind RuntimeEventKind,
	data runtimeEventData,
) {
	r.sessionSequences[sessionValue.ID]++
	sessionValue.EventSequence = r.sessionSequences[sessionValue.ID]
	effects.events = append(effects.events, RuntimeEvent{
		SessionID:            sessionValue.ID,
		ConversationBoundary: ConversationBoundaryForSession(*sessionValue),
		SessionRevision:      sessionValue.Revision,
		Sequence:             r.sessionSequences[sessionValue.ID],
		CommandID:            commandID,
		Kind:                 kind,
		At:                   r.now(),
		Data:                 eventData(data),
	})
}

func (r *Runtime) recordTurnEventLocked(
	effects *runtimeEffects,
	sessionValue *Session,
	turn *Turn,
	commandID CommandID,
	kind RuntimeEventKind,
	operationID ModelOperationID,
	toolCallID ToolCallID,
	toolAttemptID ToolAttemptID,
	waitID WaitID,
	data runtimeEventData,
) {
	turn.EventSequence++
	r.sessionSequences[sessionValue.ID]++
	sessionValue.EventSequence = r.sessionSequences[sessionValue.ID]
	effects.events = append(effects.events, RuntimeEvent{
		SessionID:            sessionValue.ID,
		TurnID:               turn.ID,
		ConversationBoundary: ConversationBoundaryForSession(*sessionValue),
		SessionRevision:      sessionValue.Revision,
		Sequence:             r.sessionSequences[sessionValue.ID],
		TurnSequence:         turn.EventSequence,
		CommandID:            commandID,
		OperationID:          operationID,
		ToolCallID:           toolCallID,
		ToolAttemptID:        toolAttemptID,
		WaitID:               waitID,
		Kind:                 kind,
		At:                   r.now(),
		Data:                 eventData(data),
	})
}

func (r *Runtime) checkpointLocked(
	effects *runtimeEffects,
	reason RuntimeEventKind,
	sessionValue *Session,
	turn *Turn,
) {
	view := CheckpointView{
		Reason:    reason,
		Session:   CloneSession(*sessionValue),
		CreatedAt: r.now(),
	}
	view.CommandIDs = r.pendingCommandCommitIDsLocked(sessionValue.ID)
	view.Session.Commands = r.commandRecordsForSessionLocked(
		sessionValue.ID,
	)
	markBaseCommandReceiptCommitState(
		&view.Session,
		view.CommandIDs,
		false,
	)
	if turn != nil {
		cloned := CloneTurn(*turn)
		view.Turn = &cloned
	}
	effects.checkpoints = append(effects.checkpoints, view)
}

func (r *Runtime) commandRecordsForSessionLocked(
	sessionID SessionID,
) []CommandRecord {
	records := make(map[CommandID]CommandRecord)
	if sessionValue := r.sessions[sessionID]; sessionValue != nil {
		for _, record := range sessionValue.Commands {
			records[record.ID] = jsonutil.CloneJSONInValue(record)
		}
	}
	for _, record := range r.commandRecords {
		if record.Receipt.SessionID != sessionID {
			continue
		}
		records[record.ID] = jsonutil.CloneJSONInValue(record)
	}

	output := make([]CommandRecord, 0, len(records))
	for _, record := range records {
		output = append(output, record)
	}
	sort.Slice(output, func(left, right int) bool {
		if !output[left].RecordedAt.Equal(output[right].RecordedAt) {
			return output[left].RecordedAt.Before(output[right].RecordedAt)
		}
		return output[left].ID < output[right].ID
	})
	return output
}

func (r *Runtime) pendingCommandCommitIDsLocked(
	sessionID SessionID,
) []CommandID {
	values := r.pendingCommandCommits[sessionID]
	if len(values) == 0 {
		return nil
	}
	output := make([]CommandID, 0, len(values))
	for id := range values {
		output = append(output, id)
	}
	slices.Sort(output)
	return output
}

func (r *Runtime) markCommandCommitPendingLocked(
	sessionID SessionID,
	commandID CommandID,
) {
	if sessionID == "" || commandID == "" || r.sessions[sessionID] == nil {
		return
	}
	if r.pendingCommandCommits == nil {
		r.pendingCommandCommits = make(map[SessionID]map[CommandID]struct{})
	}
	if r.pendingCommandCommits[sessionID] == nil {
		r.pendingCommandCommits[sessionID] = make(map[CommandID]struct{})
	}
	r.pendingCommandCommits[sessionID][commandID] = struct{}{}
}

func markBaseCommandReceiptCommitState(
	session *Session,
	commandIDs []CommandID,
	derivedIndexPending bool,
) {
	if session == nil || len(commandIDs) == 0 {
		return
	}
	wanted := make(map[CommandID]struct{}, len(commandIDs))
	for _, id := range commandIDs {
		wanted[id] = struct{}{}
	}
	for index := range session.Commands {
		if _, found := wanted[session.Commands[index].ID]; !found {
			continue
		}
		session.Commands[index].Receipt.Committed = true
		session.Commands[index].Receipt.DerivedIndexPending = derivedIndexPending
	}
}

func (r *Runtime) markCommandCommitComplete(
	sessionID SessionID,
	commandIDs []CommandID,
	derivedIndexPending bool,
) {
	if len(commandIDs) == 0 {
		return
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	for _, id := range commandIDs {
		record, found := r.commandRecords[id]
		if !found {
			continue
		}
		record.Receipt.Committed = true
		record.Receipt.DerivedIndexPending = derivedIndexPending
		r.commandRecords[id] = record
	}
	if session := r.sessions[sessionID]; session != nil {
		markBaseCommandReceiptCommitState(
			session,
			commandIDs,
			derivedIndexPending,
		)
	}
	if pending := r.pendingCommandCommits[sessionID]; pending != nil {
		for _, id := range commandIDs {
			delete(pending, id)
		}
		if len(pending) == 0 {
			delete(r.pendingCommandCommits, sessionID)
		}
	}
}

func (r *Runtime) launchEffect(fn func()) {
	r.launchEffectWithFailure(
		"basesession runtime effect",
		func(failure backgroundutil.PanicFailureError) {
			r.reportDiagnostic(r.lifecycleCtx, RuntimeDiagnostic{
				Operation: failure.Operation,
				Message:   "background effect panicked",
				Cause:     failure.Error(),
				At:        time.Now().UTC(),
			})
		},
		fn,
	)
}

func (r *Runtime) launchEffectWithFailure(
	operation string,
	onPanic func(backgroundutil.PanicFailureError),
	fn func(),
) {
	r.effectMu.Lock()
	if r.effectClosing {
		r.effectMu.Unlock()
		return
	}
	backgroundutil.Launch(&r.effectWG, operation, fn, onPanic)
	r.effectMu.Unlock()
}

func (r *Runtime) flushEffects(ctx context.Context, effects runtimeEffects) error {
	effectCtx := context.WithoutCancel(ctx)
	for _, cancel := range effects.cancels {
		cancel()
	}
	effects.cancels = nil

	r.commitMu.Lock()
	defer r.commitMu.Unlock()
	r.mu.Lock()
	for sessionID := range r.pendingCommandCommits {
		if session := r.sessions[sessionID]; session != nil {
			r.checkpointLocked(&effects, RuntimeEventSessionConfigurationChanged, session, nil)
		}
	}
	r.mu.Unlock()
	if len(effects.checkpoints) != 0 ||
		len(effects.deletedSessions) != 0 ||
		len(effects.events) != 0 ||
		len(effects.work) != 0 {
		r.pendingEffects = append(r.pendingEffects, effects)
	}
	for len(r.pendingEffects) != 0 {
		pending := r.pendingEffects[0]
		for _, checkpoint := range pending.checkpoints {
			if err := r.commitCheckpoint(effectCtx, checkpoint); err != nil {
				return err
			}
		}
		for _, tombstone := range pending.deletedSessions {
			if err := r.commitSessionDeletion(effectCtx, tombstone); err != nil {
				return err
			}
		}
		r.pendingEffects[0] = runtimeEffects{}
		r.pendingEffects = r.pendingEffects[1:]
		for _, event := range pending.events {
			r.publishEvent(effectCtx, event)
		}
		for _, work := range pending.work {
			r.launchWork(effectCtx, work)
		}
	}
	if len(r.pendingEffects) == 0 {
		r.pendingEffects = nil
	}
	return nil
}

func (r *Runtime) publishEvent(ctx context.Context, event RuntimeEvent) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	if event.TurnID != "" {
		session := r.sessions[event.SessionID]
		if session == nil || findTurn(session, event.TurnID) == nil {
			r.mu.Unlock()
			return
		}
	}

	publisher := r.deps.Events
	droppedSubscribers := 0
	for id, subscriber := range r.subscribers {
		select {
		case subscriber <- event:
		default:
			// Stream deltas are advisory. A later model-completion event
			// contains the complete authoritative text and thinking values.
			//
			// Do not disconnect a critical Base-to-Workflow subscriber only
			// because it briefly falls behind a fast provider stream. Normal
			// lifecycle events still use the disconnect-and-resync path below.
			if event.Kind == RuntimeEventModelOutputAppended {
				continue
			}

			delete(r.subscribers, id)
			close(subscriber)
			droppedSubscribers++
		}
	}
	r.mu.Unlock()

	for index := 0; index < droppedSubscribers; index++ {
		r.reportDiagnostic(ctx, RuntimeDiagnostic{
			SessionID: event.SessionID,
			TurnID:    event.TurnID,
			Operation: "runtime event subscriber",
			Message:   "runtime event subscriber buffer is full; subscriber was disconnected",
			At:        r.now(),
		})
	}

	if publisher != nil {
		r.launchEffect(func() {
			publishCtx := context.WithoutCancel(ctx)
			if err := publisher.PublishRuntimeEvent(publishCtx, event); err != nil {
				r.reportDiagnostic(publishCtx, RuntimeDiagnostic{
					SessionID: event.SessionID,
					TurnID:    event.TurnID,
					Operation: "publish runtime event",
					Message:   "runtime event publication failed",
					Cause:     err.Error(),
					At:        r.now(),
				})
			}
		})
	}
}

type checkpointCommitStatus interface {
	CheckpointCommitted() bool
}

func checkpointCommitted(err error) bool {
	if err == nil {
		return true
	}
	var status checkpointCommitStatus
	return errors.As(err, &status) && status.CheckpointCommitted()
}

func (r *Runtime) commitCheckpoint(
	ctx context.Context,
	checkpoint CheckpointView,
) error {
	if r.deps.Checkpoints == nil {
		return nil
	}

	err := r.deps.Checkpoints.HandleCheckpoint(context.WithoutCancel(ctx), checkpoint)
	if checkpointCommitted(err) {
		r.markCommandCommitComplete(
			checkpoint.Session.ID,
			checkpoint.CommandIDs,
			derivedIndexRepairPending(err),
		)
		return nil
	}
	r.reportDiagnostic(ctx, RuntimeDiagnostic{
		SessionID: checkpoint.Session.ID,
		Operation: "checkpoint",
		Message:   "checkpoint sink failed; external dispatch remains blocked",
		Cause:     err.Error(),
		At:        r.now(),
	})
	return err
}

func (r *Runtime) commitSessionDeletion(
	ctx context.Context,
	tombstone SessionTombstone,
) error {
	if tombstoneSink, ok := r.deps.Checkpoints.(SessionTombstoneSink); ok {
		err := tombstoneSink.HandleBaseSessionTombstone(
			context.WithoutCancel(ctx),
			tombstone,
		)
		if checkpointCommitted(err) {
			r.markCommandCommitComplete(
				tombstone.SessionID,
				commandIDsForBaseTombstone(tombstone),
				derivedIndexRepairPending(err),
			)
			return nil
		}
		return err
	}
	deletionSink, ok := r.deps.Checkpoints.(SessionDeletionSink)
	if !ok {
		return nil
	}
	err := deletionSink.HandleSessionDeleted(
		context.WithoutCancel(ctx),
		tombstone.SessionID,
	)
	if checkpointCommitted(err) {
		r.markCommandCommitComplete(
			tombstone.SessionID,
			commandIDsForBaseTombstone(tombstone),
			derivedIndexRepairPending(err),
		)
		return nil
	}
	return err
}

func commandIDsForBaseTombstone(
	tombstone SessionTombstone,
) []CommandID {
	output := make([]CommandID, 0, len(tombstone.Commands))
	for _, command := range tombstone.Commands {
		if command.Receipt.Committed {
			continue
		}
		output = append(output, command.ID)
	}
	return output
}

type derivedIndexRepairStatus interface {
	DerivedIndexPending() bool
}

func derivedIndexRepairPending(err error) bool {
	var status derivedIndexRepairStatus
	return errors.As(err, &status) && status.DerivedIndexPending()
}

func (r *Runtime) reportDiagnostic(ctx context.Context, diagnostic RuntimeDiagnostic) {
	sink := r.deps.Diagnostics
	r.launchEffectWithFailure(
		"basesession diagnostic sink",
		nil,
		func() {
			sink.ReportRuntimeDiagnostic(context.WithoutCancel(ctx), diagnostic)
		},
	)
}

func eventData(value runtimeEventData) jsonutil.CanonicalValue {
	if value == nil {
		return nil
	}
	raw, err := jsonutil.EncodeCanonical(value)
	if err != nil {
		return nil
	}
	return jsonutil.CanonicalValue(raw).Clone()
}

func cloneConversationMessage(value ConversationMessage) ConversationMessage {
	return jsonutil.CloneJSONInValue(value)
}

func cloneConversationMessages(values []ConversationMessage) []ConversationMessage {
	if len(values) == 0 {
		return nil
	}
	output := make([]ConversationMessage, len(values))
	for index := range values {
		output[index] = cloneConversationMessage(values[index])
	}
	return output
}

type runtimeRestorer struct {
	runtime *Runtime
}

func (r runtimeRestorer) RestoreSession(ctx context.Context, sessionValue Session) error {
	if r.runtime == nil {
		return ErrRuntimeClosed
	}
	if sessionValue.ID == "" {
		return errors.New("recovery session has an empty ID")
	}

	effects := runtimeEffects{}
	recoveryCheckpoint := false

	restoreErr := func() error {
		r.runtime.mu.Lock()
		defer r.runtime.mu.Unlock()

		if r.runtime.closed {
			return ErrRuntimeClosed
		}
		if _, found := r.runtime.sessions[sessionValue.ID]; found {
			return fmt.Errorf("recovery session %q is duplicated", sessionValue.ID)
		}

		copyValue := CloneSession(sessionValue)
		if copyValue.CreatedAt.IsZero() {
			copyValue.CreatedAt = r.runtime.now()
		}
		if copyValue.UpdatedAt.IsZero() {
			copyValue.UpdatedAt = copyValue.CreatedAt
		}

		for _, record := range copyValue.Commands {
			if existing, found := r.runtime.commandRecords[record.ID]; found &&
				existing.Fingerprint != record.Fingerprint {
				return fmt.Errorf(
					"recovery command %q conflicts with another session",
					record.ID,
				)
			}
			r.runtime.commandRecords[record.ID] = CommandRecord{
				ID:          record.ID,
				Fingerprint: record.Fingerprint,
				Receipt:     jsonutil.CloneJSONInValue(record.Receipt),
				RecordedAt:  record.RecordedAt,
			}
		}

		activeFound := false
		for index := range copyValue.Turns {
			turn := &copyValue.Turns[index]
			if turn.ID == "" {
				return fmt.Errorf("recovery turn in session %q has an empty ID", copyValue.ID)
			}
			if turn.SessionID == "" {
				turn.SessionID = copyValue.ID
			}
			if turn.SessionID != copyValue.ID {
				return fmt.Errorf("recovery turn %q belongs to another session", turn.ID)
			}
			if _, dup := r.runtime.turnToSession[turn.ID]; dup {
				return fmt.Errorf("recovery turn %q is duplicated", turn.ID)
			}
			if err := validateTurnAdmission(
				turn.Owner,
				turn.Scope,
				turn.Policy,
			); err != nil {
				return fmt.Errorf("recovery turn %q: %w", turn.ID, err)
			}

			recoveryApplied := normalizeRecoveredTurn(turn, r.runtime.now())
			for appIndex := range turn.Apps {
				app := &turn.Apps[appIndex]
				if app.Route != nil {
					continue
				}
				origin := findToolCall(turn, app.OriginToolCallID)
				if origin == nil || origin.Binding.Kind != ToolBindingKindMCP ||
					len(origin.Binding.Data) == 0 || app.ServerID == "" {
					app.UnavailableReason = "App route is unavailable"
					continue
				}
				app.Route = &AppRoute{
					ServerID:    app.ServerID,
					ResourceURI: app.ResourceURI,
					Binding:     jsonutil.CloneJSONInValue(origin.Binding),
				}
				app.UnavailableReason = ""
			}
			if !turn.State.Terminal() {
				if !turn.Scope.Isolated && activeFound {
					return fmt.Errorf(
						"recovery turn %q conflicts with another active turn in session %q",
						turn.ID,
						copyValue.ID,
					)
				}
				if !turn.Scope.Isolated {
					activeFound = true
				} else if duplicate := activeExternalTurn(
					&copyValue,
					turn.Owner,
					turn.Scope,
				); duplicate != nil && duplicate.ID != turn.ID {
					return fmt.Errorf("recovery turn %q duplicates an active external interaction scope", turn.ID)
				}
			}
			r.runtime.turnToSession[turn.ID] = copyValue.ID
			if recoveryApplied {
				r.runtime.touchSessionLocked(&copyValue)
				r.runtime.recordTurnEventLocked(
					&effects,
					&copyValue,
					turn,
					"",
					RuntimeEventRecoveryApplied,
					"",
					"",
					"",
					"",
					TurnStateChangedEventData{State: turn.State},
				)
				r.runtime.checkpointLocked(&effects, RuntimeEventRecoveryApplied, &copyValue, turn)
				recoveryCheckpoint = true
			}
		}

		r.runtime.sessions[copyValue.ID] = &copyValue
		r.runtime.sessionSequences[copyValue.ID] = copyValue.EventSequence
		return nil
	}()
	if restoreErr != nil {
		return restoreErr
	}
	if recoveryCheckpoint {
		_ = r.runtime.flushEffects(ctx, effects)
	}
	return nil
}

func (r runtimeRestorer) RestoreBaseSessionTombstone(
	_ context.Context,
	tombstone SessionTombstone,
) error {
	if r.runtime == nil {
		return ErrRuntimeClosed
	}
	if err := tombstone.Validate(); err != nil {
		return err
	}

	r.runtime.mu.Lock()
	defer r.runtime.mu.Unlock()
	if r.runtime.closed {
		return ErrRuntimeClosed
	}
	if _, found := r.runtime.sessions[tombstone.SessionID]; found {
		return fmt.Errorf(
			"recovery tombstone %q conflicts with a live session",
			tombstone.SessionID,
		)
	}
	if r.runtime.retiredSessionIDs == nil {
		r.runtime.retiredSessionIDs = make(map[SessionID]struct{})
	}
	r.runtime.retiredSessionIDs[tombstone.SessionID] = struct{}{}

	for _, record := range tombstone.Commands {
		if existing, found := r.runtime.commandRecords[record.ID]; found &&
			existing.Fingerprint != record.Fingerprint {
			return fmt.Errorf(
				"recovery tombstone command %q conflicts with another session",
				record.ID,
			)
		}
		r.runtime.commandRecords[record.ID] = jsonutil.CloneJSONInValue(record)
	}
	return nil
}

func (r runtimeRestorer) RestoreRetiredSession(_ context.Context, id SessionID) error {
	if r.runtime == nil {
		return ErrRuntimeClosed
	}
	r.runtime.mu.Lock()
	defer r.runtime.mu.Unlock()
	if r.runtime.closed {
		return ErrRuntimeClosed
	}
	if r.runtime.retiredSessionIDs == nil {
		r.runtime.retiredSessionIDs = make(map[SessionID]struct{})
	}
	r.runtime.retiredSessionIDs[id] = struct{}{}
	return nil
}

func (r *Runtime) prepareSubmission(
	ctx context.Context,
	sessionID SessionID,
	defaults SessionConfiguration,
	input UserInput,
	operationID ModelOperationID,
	persistConfiguration bool,
) (PreparedSubmission, error) {
	input, err := r.prepareUserInputAttachments(
		ctx,
		attachmentStorageOwner(
			sessionID,
			input.MessageID,
			input.MessageCreatedAt,
		),
		input,
	)
	if err != nil {
		return PreparedSubmission{}, err
	}

	prepared, err := r.deps.Preparation.PrepareSubmission(
		ctx,
		SubmissionPreparationRequest{
			SessionID:            sessionID,
			Defaults:             defaults,
			Input:                input,
			OperationID:          operationID,
			PersistConfiguration: persistConfiguration,
		},
	)
	if err != nil {
		return PreparedSubmission{}, err
	}

	prepared.PersistConfiguration = persistConfiguration
	return prepared, nil
}

func (r *Runtime) prepareUserInputAttachments(
	ctx context.Context,
	owner attachmentRuntime.AttachmentStorageOwner,
	input UserInput,
) (UserInput, error) {
	if len(input.Attachments) != 0 {
		for index := range input.Attachments {
			if err := input.Attachments[index].Validate(); err != nil {
				return UserInput{}, fmt.Errorf(
					"validate attachment handle %d: %w",
					index,
					err,
				)
			}
		}
	}

	if len(input.AttachmentReferences) != 0 {
		normalizedRefs, err := r.prepareAttachments(
			ctx,
			owner,
			input.AttachmentReferences,
		)
		if err != nil {
			return UserInput{}, err
		}
		for index, ref := range normalizedRefs {
			if ref.Handle == nil {
				return UserInput{}, fmt.Errorf(
					"prepared attachment reference %d has no handle",
					index,
				)
			}
			if err := ref.Handle.Validate(); err != nil {
				return UserInput{}, fmt.Errorf(
					"validate prepared attachment handle %d: %w",
					index,
					err,
				)
			}
			input.Attachments = append(input.Attachments, *ref.Handle)
		}
	}
	// Source references are command-only. Durable Session state retains only
	// immutable snapshot handles and never stores mutable local paths or URLs.
	input.AttachmentReferences = nil

	return input, nil
}

func (r *Runtime) prepareAttachments(
	ctx context.Context,
	owner attachmentRuntime.AttachmentStorageOwner,
	references []attachmentRuntime.AttachmentReference,
) (normalizedRefs []attachmentRuntime.AttachmentReference, err error) {
	if len(references) == 0 {
		return nil, nil
	}
	return r.deps.Attachments.PrepareAttachments(ctx, owner, references)
}

func attachmentStorageOwner(
	sessionID SessionID,
	messageID MessageID,
	createdAt time.Time,
) attachmentRuntime.AttachmentStorageOwner {
	return attachmentRuntime.AttachmentStorageOwner{
		Namespace: "session",
		ParentID:  string(sessionID),
		ItemID:    string(messageID),
		CreatedAt: createdAt.UTC(),
	}
}

func normalizeTurnLimits(input *TurnLimits) (TurnLimits, error) {
	output := TurnLimits{
		MaxModelOperations: defaultTurnMaxModelOperations,
		MaxToolAttempts:    defaultTurnMaxToolAttempts,
	}
	if input == nil {
		return output, nil
	}

	output = jsonutil.CloneJSONInValue(*input)
	if output.MaxModelOperations < 0 || output.MaxToolAttempts < 0 {
		return TurnLimits{}, errors.New("turn limits cannot be negative")
	}
	if output.MaxModelOperations == 0 {
		output.MaxModelOperations = defaultTurnMaxModelOperations
	}
	if output.MaxToolAttempts == 0 {
		output.MaxToolAttempts = defaultTurnMaxToolAttempts
	}
	if output.MaxModelOperations > maxTurnMaxModelOperations {
		return TurnLimits{}, fmt.Errorf("turn model-operation limit cannot exceed %d", maxTurnMaxModelOperations)
	}
	if output.MaxToolAttempts > maxTurnMaxToolAttempts {
		return TurnLimits{}, fmt.Errorf("turn tool-attempt limit cannot exceed %d", maxTurnMaxToolAttempts)
	}
	return output, nil
}

func uniqueArtifactReferences(values []ArtifactReference) []ArtifactReference {
	seen := make(map[string]struct{}, len(values))
	output := make([]ArtifactReference, 0, len(values))
	for _, value := range values {
		key := value.RootID + "\x00" + value.ArtifactID
		if value.RootID == "" || value.ArtifactID == "" {
			continue
		}
		if _, found := seen[key]; found {
			continue
		}
		seen[key] = struct{}{}
		output = append(output, value)
	}
	return output
}

func hasPendingRecoveryReview(turn *Turn) bool {
	if turn == nil {
		return false
	}
	for _, wait := range turn.Waits {
		if wait.Kind != WaitKindRecovery {
			continue
		}
		if wait.Status == WaitStatusPending || wait.Status == WaitStatusResolving {
			return true
		}
	}
	return false
}

func toolMutationMessage(turn *Turn, call *ToolCall) string {
	if turn == nil || call == nil {
		return toolCallNotFound
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		return "terminal or cancelling turns cannot change tool calls"
	}
	if hasPendingRecoveryReview(turn) {
		return "recovery review must be resolved before changing tool calls"
	}
	if turn.ActiveModelOperationID != "" {
		return "tool calls cannot change while a model operation is active"
	}
	if call.ConsumedByOperationID != "" {
		return "the selected tool result has already been consumed"
	}

	latest := latestBatchOperationID(turn)
	if latest != "" && call.OriginOperationID != latest {
		return "the tool call does not belong to the current tool batch"
	}

	switch call.State {
	case ToolCallStateEvaluationQueued,
		ToolCallStateEvaluating,
		ToolCallStateExecutionQueued,
		ToolCallStateWaiting,
		ToolCallStateRunning:
		return "tool call is active and cannot be changed manually"
	default:
		return ""
	}
}

func (r *Runtime) resumeRecoveredModelLocked(
	sessionValue *Session,
	turn *Turn,
	commandID CommandID,
	effects *runtimeEffects,
) (runtimeWork, bool, error) {
	if turn == nil || sessionValue == nil {
		return runtimeWork{}, false, errors.New("recovered turn is unavailable")
	}
	if turn.ActiveModelOperationID != "" {
		return runtimeWork{}, false, errors.New("a model operation is already active")
	}
	if !allRequiredCallsResolved(turn) {
		return runtimeWork{}, false, nil
	}
	if len(turn.ModelOperations) == 0 {
		return runtimeWork{}, false, nil
	}

	latest := turn.ModelOperations[len(turn.ModelOperations)-1]
	if latest.State != ModelOperationStateInterrupted {
		return runtimeWork{}, false, nil
	}
	if strings.TrimSpace(string(latest.Current.ID)) == "" {
		return runtimeWork{}, false, errors.New("recovered interrupted model operation has no current message")
	}

	operationDefaults := jsonutil.CloneJSONInValue(latest.Defaults)
	work, err := r.startModelOperationLocked(
		sessionValue,
		turn,
		commandID,
		"",
		latest.Current.ID,
		nil,
		&operationDefaults,
		latest.CapturedInvocation,
		nil,
		false,
		false,
		effects,
	)
	if err != nil {
		return runtimeWork{}, false, err
	}
	return work, true, nil
}

func (r *Runtime) cancelOutstandingWaitsLocked(turn *Turn, reason string) {
	if turn == nil {
		return
	}
	for index := range turn.Waits {
		wait := &turn.Waits[index]
		if wait.Status != WaitStatusPending && wait.Status != WaitStatusResolving {
			continue
		}
		wait.Status = WaitStatusCancelled
		wait.Error = reason
		wait.UpdatedAt = r.now()
		r.clearWaitReferenceLocked(wait.ID)
	}
}

func (r *Runtime) cancelWaitExpiryLocked(waitID WaitID) {
	if cancel, found := r.waitExpirers[waitID]; found {
		delete(r.waitExpirers, waitID)
		cancel()
	}
	delete(r.waitExpiryGenerations, waitID)
}

func (r *Runtime) scheduleWaitExpiryLocked(
	effects *runtimeEffects,
	sessionID SessionID,
	turnID TurnID,
	wait Wait,
) {
	if effects == nil || wait.ID == "" || wait.ExpiresAt == nil || wait.Status != WaitStatusPending {
		return
	}
	if r.waitExpiryGenerations == nil {
		r.waitExpiryGenerations = make(map[WaitID]uint64)
	}
	r.cancelWaitExpiryLocked(wait.ID)
	r.waitExpirySequence++
	r.waitExpiryGenerations[wait.ID] = r.waitExpirySequence
	effects.work = append(effects.work, runtimeWork{
		Kind:                 workExpireWait,
		SessionID:            sessionID,
		TurnID:               turnID,
		WaitID:               wait.ID,
		WaitExpiryGeneration: r.waitExpirySequence,
	})
}

func (r *Runtime) clearWaitReferenceLocked(waitID WaitID) {
	r.cancelWaitExpiryLocked(waitID)
	delete(r.waitReferences, waitID)
}

func (r *Runtime) cancelUndispatchedLocked(turn *Turn) {
	if turn == nil {
		return
	}
	now := r.now()

	for index := range turn.ModelOperations {
		operation := &turn.ModelOperations[index]
		switch operation.State {
		case ModelOperationStateQueued, ModelOperationStatePreparing:
			operation.State = ModelOperationStateCancelled
			operation.FinishedAt = now
			operation.Error = &OperationError{
				Code:    string(TurnStateCancelled),
				Message: "cancelled before model invocation",
			}
			if turn.ActiveModelOperationID == operation.ID {
				turn.ActiveModelOperationID = ""
			}
		default:
		}
	}

	for index := range turn.Waits {
		wait := &turn.Waits[index]
		if wait.Status != WaitStatusPending && wait.Status != WaitStatusResolving {
			continue
		}
		wait.Status = WaitStatusCancelled
		wait.Error = "turn was cancelled"
		wait.UpdatedAt = now
		r.clearWaitReferenceLocked(wait.ID)
	}

	for index := range turn.ToolCalls {
		call := &turn.ToolCalls[index]
		switch call.State {
		case ToolCallStatePending,
			ToolCallStateEvaluationQueued,
			ToolCallStateEvaluating,
			ToolCallStateReady,
			ToolCallStateExecutionQueued,
			ToolCallStateWaiting:
			call.State = ToolCallStateCancelled
			call.Authorization = nil
			call.WaitID = ""
		default:
		}
	}

	turn.RequestedToolCallIDs = nil
}

func hasActiveExternalWork(turn *Turn) bool {
	if turn == nil {
		return false
	}
	for _, operation := range turn.ModelOperations {
		if operation.State == ModelOperationStateRunning {
			return true
		}
	}
	for _, call := range turn.ToolCalls {
		if call.State == ToolCallStateRunning {
			return true
		}
	}
	return false
}

func (r *Runtime) releaseQueuedToolWorkLocked(
	sessionValue *Session,
	turn *Turn,
	call *ToolCall,
) bool {
	if sessionValue == nil || turn == nil || call == nil {
		return false
	}
	switch call.State {
	case ToolCallStateEvaluationQueued:
		call.State = ToolCallStatePending
	case ToolCallStateExecutionQueued:
		call.State = ToolCallStateReady
	default:
		return false
	}
	r.touchTurnLocked(sessionValue, turn)
	return true
}

func (r *Runtime) prepareConfiguration(
	ctx context.Context,
	sessionID SessionID,
	defaults SessionConfiguration,
) (SessionConfiguration, error) {
	prepared, err := r.prepareSubmission(ctx, sessionID, defaults, UserInput{}, "", true)
	if err != nil {
		return SessionConfiguration{}, err
	}
	return prepared.Defaults, nil
}

func retryToolMutationMessage(turn *Turn, call *ToolCall) string {
	if turn == nil || call == nil {
		return toolCallNotFound
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		return "terminal or cancelling turns cannot change tool calls"
	}
	if turn.ActiveModelOperationID != "" {
		return "tool calls cannot change while a model operation is active"
	}
	if call.ConsumedByOperationID != "" {
		return "the selected tool result has already been consumed"
	}

	latest := latestBatchOperationID(turn)
	if latest != "" && call.OriginOperationID != latest {
		return "the tool call does not belong to the current tool batch"
	}

	switch call.State {
	case ToolCallStateEvaluationQueued,
		ToolCallStateEvaluating,
		ToolCallStateExecutionQueued,
		ToolCallStateWaiting,
		ToolCallStateRunning:
		return "tool call is active and cannot be changed manually"
	default:
		return ""
	}
}

func (r *Runtime) retireToolRetryRecoveryWaitsLocked(
	turn *Turn,
	callID ToolCallID,
) {
	if r == nil || turn == nil {
		return
	}
	for index := range turn.Waits {
		wait := &turn.Waits[index]
		if wait.Kind != WaitKindRecovery ||
			wait.Status != WaitStatusPending {
			continue
		}
		if wait.ToolCallID != "" && wait.ToolCallID != callID {
			continue
		}
		wait.Status = WaitStatusResolved
		wait.Error = ""
		wait.UpdatedAt = r.now()
		r.clearWaitReferenceLocked(wait.ID)
	}
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func normalizeRecoveredTurn(turn *Turn, now time.Time) bool {
	if turn == nil {
		return false
	}
	changed := false
	if turn.SkillState.ID != "" || turn.SkillState.EstablishedGeneration != 0 {
		turn.SkillState.ID = ""
		turn.SkillState.EstablishedGeneration = 0
		turn.SkillState.Generation++
		changed = true
	}

	requiresRecoveryReview := false

	for operationIndex := range turn.ModelOperations {
		operation := &turn.ModelOperations[operationIndex]
		switch operation.State {
		case ModelOperationStateQueued,
			ModelOperationStatePreparing,
			ModelOperationStateRunning:
			requiresRecoveryReview = true
			operation.State = ModelOperationStateInterrupted
			operation.FinishedAt = now
			operation.Error = &OperationError{
				Code:    "recovered_model_interrupted",
				Message: "model operation was in flight when the runtime stopped",
			}
			changed = true
		default:
		}
	}

	for callIndex := range turn.ToolCalls {
		call := &turn.ToolCalls[callIndex]
		for attemptIndex := range call.Attempts {
			attempt := &call.Attempts[attemptIndex]
			if attempt.State == ToolAttemptStateQueued || attempt.State == ToolAttemptStateRunning {
				requiresRecoveryReview = true
				attempt.State = ToolAttemptStateUncertain
				attempt.Uncertain = true
				attempt.FinishedAt = now
				if attempt.Error == "" {
					attempt.Error = "external tool outcome is uncertain after recovery"
				}
				changed = true
			}
		}

		switch call.State {
		case ToolCallStateEvaluationQueued,
			ToolCallStateEvaluating,
			ToolCallStateExecutionQueued,
			ToolCallStateWaiting,
			ToolCallStateRunning:
			requiresRecoveryReview = true
			call.State = ToolCallStateFailed
			call.LastFailure = "external tool outcome requires recovery decision"
			changed = true
		default:
		}
	}

	for waitIndex := range turn.Waits {
		wait := &turn.Waits[waitIndex]
		if wait.Status != WaitStatusPending && wait.Status != WaitStatusResolving {
			continue
		}
		if wait.Kind == WaitKindRecovery {
			requiresRecoveryReview = true
			if wait.Status == WaitStatusResolving {
				wait.Status = WaitStatusPending
				wait.Error = ""
				wait.UpdatedAt = now
				changed = true
			}
			continue
		}
		requiresRecoveryReview = true
		wait.Status = WaitStatusInvalid
		wait.Error = "wait executor state is unavailable after runtime recovery"
		wait.UpdatedAt = now
		changed = true
	}

	if !turn.State.Terminal() &&
		(turn.State == TurnStateQueued ||
			turn.State == TurnStateRunning ||
			turn.State == TurnStateCancelling ||
			requiresRecoveryReview) {
		if turn.State != TurnStateWaiting || turn.Outcome != nil {
			changed = true
		}
		turn.State = TurnStateWaiting
		turn.Outcome = nil
		if ensureRecoveryWait(turn, now) {
			changed = true
		}
	}

	if turn.ActiveModelOperationID != "" {
		turn.ActiveModelOperationID = ""
		changed = true
	}

	paused := turn.State == TurnStatePaused
	if turn.Controls.Paused != paused {
		turn.Controls.Paused = paused
		changed = true
	}
	if turn.Controls.CancellationRequested {
		turn.Controls.CancellationRequested = false
		changed = true
	}

	if changed {
		turn.Revision++
		turn.UpdatedAt = now
	}
	return changed
}

func ensureRecoveryWait(turn *Turn, now time.Time) bool {
	for _, wait := range turn.Waits {
		if wait.Kind == WaitKindRecovery &&
			(wait.Status == WaitStatusPending || wait.Status == WaitStatusResolving) {
			return false
		}
	}

	summary := jsonutil.MustCanonicalValue(RecoveryWaitSummary{
		Message: "recovered work requires review before new external work is dispatched",
	})
	turn.Waits = append(turn.Waits, Wait{
		ID:                 WaitID(fmt.Sprintf("recovery-%s-%d", turn.ID, now.UnixNano())),
		Kind:               WaitKindRecovery,
		Status:             WaitStatusPending,
		Summary:            summary,
		AllowedResolutions: []WaitResolution{WaitResolutionContinue, WaitResolutionCancel},
		CreatedAt:          now,
		UpdatedAt:          now,
	})
	return true
}

func isTurnDispatchCancelKey(key string, turnID TurnID) bool {
	turn := string(turnID) + ":"
	return strings.HasPrefix(key, "model:"+turn) ||
		strings.HasPrefix(key, "tool-evaluation:"+turn) ||
		strings.HasPrefix(key, "tool-execution:"+turn) ||
		strings.HasPrefix(key, "wait-resolution:"+turn)
}
