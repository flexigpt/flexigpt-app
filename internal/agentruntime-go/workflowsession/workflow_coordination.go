package workflowsession

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type WorkflowEventContract struct {
	Name              string                  `json:"name"`
	Source            string                  `json:"source"`
	Schema            jsonutil.CanonicalValue `json:"schema"`
	CorrelationSchema jsonutil.CanonicalValue `json:"correlationSchema,omitempty"`
}

type WorkflowChannel struct {
	Name        string                  `json:"name"`
	Schema      jsonutil.CanonicalValue `json:"schema"`
	MaxMessages int                     `json:"maxMessages,omitempty"`
	MaxBytes    int                     `json:"maxBytes,omitempty"`
	Readers     []string                `json:"readers,omitempty"`
	Writers     []string                `json:"writers,omitempty"`
}

type WorkflowSubscription struct {
	Name        string           `json:"name"`
	Event       string           `json:"event"`
	Correlation *WorkflowValue   `json:"correlation,omitempty"`
	Filter      *WorkflowValue   `json:"filter,omitempty"`
	Retention   WorkflowDuration `json:"retention,omitempty"`
	Capacity    int              `json:"capacity,omitempty"`
	MaxBytes    int              `json:"maxBytes,omitempty"`
}

type WorkflowSubscriptionState struct {
	Name              string                      `json:"name"`
	Event             string                      `json:"event"`
	Source            string                      `json:"source"`
	OwnerFrameID      ProgramFrameID              `json:"ownerFrameID,omitempty"`
	Correlation       jsonutil.CanonicalValue     `json:"correlation,omitempty"`
	CorrelationSchema jsonutil.CanonicalValue     `json:"correlationSchema,omitempty"`
	DataSchema        jsonutil.CanonicalValue     `json:"dataSchema,omitempty"`
	Filter            *WorkflowWaitFilter         `json:"filter,omitempty"`
	Retention         WorkflowDuration            `json:"retention,omitempty"`
	Capacity          int                         `json:"capacity"`
	MaxBytes          int                         `json:"maxBytes"`
	ActivatedAt       time.Time                   `json:"activatedAt"`
	Accepted          []WorkflowSubscriptionEvent `json:"accepted,omitempty"`
	Bytes             int                         `json:"bytes,omitempty"`
}

// WorkflowSubscriptionEvent is one subscription-local acceptance fact. Event
// data remains canonical in Execution.Signals, while this record preserves
// durable retention, capacity, and subscription-identity semantics.
type WorkflowSubscriptionEvent struct {
	Source     string    `json:"source"`
	ID         string    `json:"id"`
	AcceptedAt time.Time `json:"acceptedAt"`
	Bytes      int       `json:"bytes"`
}

type WorkflowWaitFilter struct {
	Filters  []WorkflowValue         `json:"filters"`
	Input    jsonutil.CanonicalValue `json:"input"`
	State    jsonutil.CanonicalValue `json:"state"`
	Messages jsonutil.CanonicalValue `json:"messages,omitempty"`
	Steps    []WorkflowStepOutcome   `json:"steps"`
	Scope    WorkflowScopeContext    `json:"scope"`
	Time     time.Time               `json:"time"`
}

type WorkflowEventWait struct {
	Subscription string         `json:"subscription"`
	Match        *WorkflowValue `json:"match,omitempty"`
	Consume      bool           `json:"consume,omitempty"`
}

type WorkflowChannelWait struct {
	Channel string         `json:"channel"`
	Cursor  *WorkflowValue `json:"cursor,omitempty"`
	Match   *WorkflowValue `json:"match,omitempty"`
	Consume bool           `json:"consume,omitempty"`
}

type WorkflowCompletionWait struct {
	Handle WorkflowValue `json:"handle"`
}

type WorkflowHumanWait struct {
	Users          *WorkflowValue          `json:"users,omitempty"`
	Roles          *WorkflowValue          `json:"roles,omitempty"`
	Request        WorkflowValue           `json:"request"`
	ResponseSchema jsonutil.CanonicalValue `json:"responseSchema"`
}

type WorkflowEmit struct {
	Destination      EmitDestination `json:"destination"`
	Kind             string          `json:"kind,omitempty"`
	Data             WorkflowValue   `json:"data"`
	Correlation      *WorkflowValue  `json:"correlation,omitempty"`
	DeduplicationKey *WorkflowValue  `json:"deduplicationKey,omitempty"`
}

func (e WorkflowEventContract) Validate() error {
	if err := validateID("workflow event name", e.Name); err != nil {
		return err
	}
	if err := validateID("workflow event source", e.Source); err != nil {
		return err
	}
	if len(e.Schema) == 0 || !e.Schema.Valid() || !e.CorrelationSchema.Valid() {
		return errors.New("workflow event schema is invalid")
	}
	return nil
}

func (c WorkflowChannel) Validate() error {
	if err := validateID("workflow channel name", c.Name); err != nil {
		return err
	}
	if len(c.Schema) == 0 || !c.Schema.Valid() {
		return errors.New("workflow channel schema is invalid")
	}
	if c.MaxMessages < 0 || c.MaxBytes < 0 {
		return errors.New("workflow channel limits cannot be negative")
	}
	if err := validateWorkflowChannelPaths(c.Readers); err != nil {
		return err
	}
	return validateWorkflowChannelPaths(c.Writers)
}

func validateWorkflowChannelPaths(values []string) error {
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if err := validateID("workflow channel step path", value); err != nil {
			return err
		}
		if _, duplicate := seen[value]; duplicate {
			return errors.New("workflow channel path is duplicated")
		}
		seen[value] = struct{}{}
	}
	return nil
}

func (s WorkflowSubscription) Validate() error {
	if err := validateID("workflow subscription name", s.Name); err != nil {
		return err
	}
	if err := validateID("workflow subscription event", s.Event); err != nil {
		return err
	}
	if s.Correlation != nil {
		if err := s.Correlation.Validate(); err != nil {
			return err
		}
	}
	if s.Filter != nil {
		if err := s.Filter.Validate(); err != nil {
			return err
		}
	}
	if s.Retention != "" {
		if err := validateWorkflowTimeout(s.Retention); err != nil {
			return err
		}
	}
	if s.Capacity < 0 || s.Capacity > maximumCoordinationRecords {
		return errors.New("workflow subscription capacity is invalid")
	}
	if s.MaxBytes < 0 || s.MaxBytes > maximumCoordinationBytes {
		return errors.New("workflow subscription byte limit is invalid")
	}
	return nil
}

func validateWorkflowSubscriptions(values []WorkflowSubscription) error {
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if err := value.Validate(); err != nil {
			return err
		}
		if _, duplicate := seen[value.Name]; duplicate {
			return errors.New("workflow subscription is duplicated")
		}
		seen[value.Name] = struct{}{}
	}
	return nil
}

func (s WorkflowSubscriptionState) Validate() error {
	if err := validateID("workflow subscription name", s.Name); err != nil {
		return err
	}
	if err := validateID("workflow subscription event", s.Event); err != nil {
		return err
	}
	if err := validateID("workflow subscription source", s.Source); err != nil {
		return err
	}
	if s.OwnerFrameID != "" {
		if err := validateID(
			"workflow subscription owner frame ID",
			string(s.OwnerFrameID),
		); err != nil {
			return err
		}
	}
	if s.Capacity < 1 || s.Capacity > maximumCoordinationRecords {
		return errors.New("workflow subscription state capacity is invalid")
	}
	if s.MaxBytes < 1 || s.MaxBytes > maximumCoordinationBytes {
		return errors.New("workflow subscription state byte limit is invalid")
	}
	if s.Retention != "" {
		if err := validateWorkflowTimeout(s.Retention); err != nil {
			return err
		}
	}

	if !s.Correlation.Valid() ||
		!s.CorrelationSchema.Valid() ||
		!s.DataSchema.Valid() {
		return errors.New("workflow subscription state is invalid")
	}
	if s.Filter != nil {
		if err := s.Filter.Validate(); err != nil {
			return err
		}
	}
	seen := make(map[string]struct{}, len(s.Accepted))
	bytes := 0
	for _, event := range s.Accepted {
		if err := event.Validate(); err != nil {
			return err
		}
		identity := event.Source + "\x00" + event.ID
		if _, duplicate := seen[identity]; duplicate {
			return errors.New("workflow subscription event is duplicated")
		}
		seen[identity] = struct{}{}
		bytes += event.Bytes
	}
	if len(s.Accepted) > s.Capacity {
		return errors.New("workflow subscription capacity is exceeded")
	}
	if bytes > s.MaxBytes {
		return errors.New("workflow subscription byte limit is exceeded")
	}
	if s.Bytes != 0 && s.Bytes != bytes {
		return errors.New("workflow subscription byte accounting is invalid")
	}
	return nil
}

func (e WorkflowSubscriptionEvent) Validate() error {
	if err := validateID("workflow subscription event source", e.Source); err != nil {
		return err
	}
	if err := validateID("workflow subscription event ID", e.ID); err != nil {
		return err
	}
	if e.AcceptedAt.IsZero() || e.Bytes < 0 {
		return errors.New("workflow subscription event is invalid")
	}
	return nil
}

func workflowSubscriptionLimits(
	value WorkflowSubscription,
) (capacity, maxBytes int) {
	capacity = value.Capacity
	if capacity == 0 {
		capacity = maximumCoordinationRecords
	}
	maxBytes = value.MaxBytes
	if maxBytes == 0 {
		maxBytes = maximumCoordinationBytes
	}
	return capacity, maxBytes
}

func workflowSubscriptionIdentity(
	frameID ProgramFrameID,
	subscription string,
) SubscriptionConsumption {
	return SubscriptionConsumption{
		FrameID:      frameID,
		Subscription: subscription,
	}
}

func (a WaitAssignees) Validate() error {
	if len(a.Users) == 0 && len(a.Roles) == 0 {
		return errors.New("human wait has no assignees")
	}
	seenUsers := make(map[string]struct{}, len(a.Users))
	for _, user := range a.Users {
		if err := validateID("human wait user", user); err != nil {
			return err
		}
		if _, duplicate := seenUsers[user]; duplicate {
			return errors.New("human wait user is duplicated")
		}
		seenUsers[user] = struct{}{}
	}
	seenRoles := make(map[string]struct{}, len(a.Roles))
	for _, role := range a.Roles {
		if err := validateID("human wait role", role); err != nil {
			return err
		}
		if _, duplicate := seenRoles[role]; duplicate {
			return errors.New("human wait role is duplicated")
		}
		seenRoles[role] = struct{}{}
	}
	return nil
}

func (f WorkflowWaitFilter) Validate() error {
	if len(f.Filters) == 0 ||
		!f.Input.Valid() ||
		!f.State.Valid() ||
		!f.Messages.Valid() {
		return errors.New("workflow wait filter is invalid")
	}
	for _, value := range f.Filters {
		if err := value.Validate(); err != nil {
			return err
		}
	}
	if err := f.Scope.Validate(); err != nil {
		return err
	}
	if f.Time.IsZero() {
		return errors.New("workflow wait filter has no logical time")
	}
	for _, outcome := range f.Steps {
		if err := outcome.Validate(); err != nil {
			return fmt.Errorf("workflow wait filter step outcome: %w", err)
		}
	}
	return nil
}

func (f WorkflowWaitFilter) Matches(event jsonutil.CanonicalValue) (bool, error) {
	if err := f.Validate(); err != nil {
		return false, err
	}
	if !event.Valid() {
		return false, errors.New("workflow wait event is invalid")
	}

	interpreter, err := NewWorkflowInterpreter()
	if err != nil {
		return false, err
	}
	activationState := WorkflowState{
		Version:     WorkflowInterpreterVersion,
		State:       f.State.Clone(),
		Messages:    f.Messages.Clone(),
		Outcomes:    cloneWorkflowStepOutcomes(f.Steps),
		LogicalTime: f.Time.UTC(),
	}
	activation, err := workflowActivation(
		WorkflowProgram{
			Input: f.Input.Clone(),
			Scope: cloneWorkflowScopeContext(f.Scope),
		},
		activationState,
	)
	if err != nil {
		return false, err
	}
	eventValue, err := workflowActivationValue(event)
	if err != nil {
		return false, err
	}
	activation["event"] = eventValue

	for _, filter := range f.Filters {
		value, err := interpreter.evaluateWithActivation(filter, activation)
		if err != nil {
			return false, err
		}
		matched, err := jsonutil.DecodeCanonicalValue[bool](value)
		if err != nil {
			return false, err
		}
		if !matched {
			return false, nil
		}
	}
	return true, nil
}

func (i *WorkflowInterpreter) evaluateWithActivation(
	value WorkflowValue,
	activation map[string]any,
) (jsonutil.CanonicalValue, error) {
	switch value.Kind {
	case WorkflowValueLiteral:
		return value.Literal.Clone(), nil

	case WorkflowValueExpression:
		if i == nil || i.env == nil {
			return nil, errors.New("workflow expression runtime is unavailable")
		}
		compiled, issues := i.env.Compile(value.Expression)
		if issues != nil && issues.Err() != nil {
			return nil, fmt.Errorf("compile workflow expression: %w", issues.Err())
		}
		executable, err := i.env.Program(compiled)
		if err != nil {
			return nil, err
		}
		result, _, err := executable.Eval(activation)
		if err != nil {
			return nil, fmt.Errorf("evaluate workflow expression: %w", err)
		}
		return canonicalWorkflowCELValue(result)

	case WorkflowValueObject:
		output := make(map[string]jsonutil.CanonicalValue, len(value.Object))
		for _, field := range value.Object {
			child, err := i.evaluateWithActivation(field.Value, activation)
			if err != nil {
				return nil, err
			}
			output[field.Key] = child
		}
		return canonicalWorkflowValue(output)

	case WorkflowValueArray:
		output := make([]jsonutil.CanonicalValue, len(value.Array))
		for index := range value.Array {
			child, err := i.evaluateWithActivation(value.Array[index], activation)
			if err != nil {
				return nil, err
			}
			output[index] = child
		}
		return canonicalWorkflowValue(output)

	default:
		return nil, errors.New("workflow value kind is unsupported")
	}
}

func (w WorkflowEventWait) Validate() error {
	if err := validateID("workflow event wait subscription", w.Subscription); err != nil {
		return err
	}
	if w.Match != nil {
		return w.Match.Validate()
	}
	return nil
}

func (w WorkflowChannelWait) Validate() error {
	if err := validateID("workflow channel wait channel", w.Channel); err != nil {
		return err
	}
	if w.Cursor != nil {
		if err := w.Cursor.Validate(); err != nil {
			return err
		}
	}
	if w.Match != nil {
		return w.Match.Validate()
	}
	return nil
}

func (w WorkflowCompletionWait) Validate() error {
	return w.Handle.Validate()
}

func (w WorkflowHumanWait) Validate() error {
	if w.Users == nil && w.Roles == nil {
		return errors.New("workflow human wait has no assignee expression")
	}
	if w.Users != nil {
		if err := w.Users.Validate(); err != nil {
			return err
		}
	}
	if w.Roles != nil {
		if err := w.Roles.Validate(); err != nil {
			return err
		}
	}
	if err := w.Request.Validate(); err != nil {
		return err
	}
	if len(w.ResponseSchema) == 0 || !w.ResponseSchema.Valid() {
		return errors.New("workflow human wait response schema is invalid")
	}
	return nil
}

func (e WorkflowEmit) Validate() error {
	switch {
	case e.Destination.Channel == "" && e.Destination.Event == "":
		return errors.New("workflow emit has no destination")
	case e.Destination.Channel != "" && e.Destination.Event != "":
		return errors.New("workflow emit destination is ambiguous")
	}
	if err := e.Data.Validate(); err != nil {
		return err
	}
	if e.Correlation != nil {
		if err := e.Correlation.Validate(); err != nil {
			return err
		}
	}
	if e.DeduplicationKey != nil {
		return e.DeduplicationKey.Validate()
	}
	return nil
}

func (i *WorkflowInterpreter) activateWorkflowSubscriptions(
	program WorkflowProgram,
	state *WorkflowState,
) error {
	if state == nil {
		return errors.New("workflow state is unavailable")
	}
	state.Subscriptions = cloneWorkflowSubscriptionStates(program.Scope.OuterSubscriptions)
	active := make(map[string]struct{}, len(state.Subscriptions)+len(program.Root.Listen))
	for _, subscription := range state.Subscriptions {
		active[subscription.Name] = struct{}{}
	}

	for _, declaration := range program.Root.Listen {
		if _, duplicate := active[declaration.Name]; duplicate {
			return fmt.Errorf("workflow subscription %q shadows an active subscription", declaration.Name)
		}
		event, found := workflowEventForName(program, declaration.Event)
		if !found {
			return fmt.Errorf("workflow subscription %q has no event", declaration.Name)
		}

		filter, err := i.workflowWaitFilter(
			program,
			*state,
			declaration.Filter,
		)
		if err != nil {
			return err
		}

		correlation := jsonutil.CanonicalValue(nil)
		if declaration.Correlation != nil {
			value, err := i.evaluate(*declaration.Correlation, program, *state)
			if err != nil {
				return err
			}
			if err := validateWorkflowSchema(event.CorrelationSchema, value); err != nil {
				return fmt.Errorf("validate workflow subscription correlation: %w", err)
			}
			correlation = value
		}

		capacity, maxBytes := workflowSubscriptionLimits(declaration)
		state.Subscriptions = append(state.Subscriptions, WorkflowSubscriptionState{
			Name:              declaration.Name,
			Event:             event.Name,
			Source:            event.Source,
			Correlation:       correlation,
			CorrelationSchema: event.CorrelationSchema.Clone(),
			DataSchema:        event.Schema.Clone(),
			Filter:            filter,
			Retention:         declaration.Retention,
			Capacity:          capacity,
			MaxBytes:          maxBytes,
			ActivatedAt:       state.LogicalTime.UTC(),
		})
		active[declaration.Name] = struct{}{}
	}
	return nil
}

func ensureWorkflowSubscriptionOwners(
	state *WorkflowState,
	frameID ProgramFrameID,
) {
	if state == nil || frameID == "" {
		return
	}
	for index := range state.Subscriptions {
		if state.Subscriptions[index].OwnerFrameID == "" {
			state.Subscriptions[index].OwnerFrameID = frameID
		}
	}
}

func (i *WorkflowInterpreter) workflowWaitFilter(
	program WorkflowProgram,
	state WorkflowState,
	values ...*WorkflowValue,
) (*WorkflowWaitFilter, error) {
	filters := make([]WorkflowValue, 0, len(values))
	for _, value := range values {
		if value != nil {
			filters = append(filters, cloneWorkflowValue(*value))
		}
	}
	if len(filters) == 0 {
		return nil, nil
	}
	return &WorkflowWaitFilter{
		Filters:  filters,
		Input:    program.Input.Clone(),
		State:    state.State.Clone(),
		Messages: state.Messages.Clone(),
		Steps:    cloneWorkflowStepOutcomes(workflowScopeOutcomes(program, state)),
		Scope:    cloneWorkflowScopeContext(program.Scope),
		Time:     state.LogicalTime.UTC(),
	}, nil
}

func (i *WorkflowInterpreter) wait(
	frame ProgramFrame,
	program WorkflowProgram,
	state WorkflowState,
	path string,
	spec WorkflowWait,
) (ProgramTransition, error) {
	switch {
	case spec.After != nil || spec.At != nil:
		return i.timerWait(program, state, path, spec)

	case spec.Event != nil:
		subscription, found := workflowSubscriptionForName(state, spec.Event.Subscription)
		if !found {
			return workflowFailure(state, "workflow_wait_invalid", "workflow event subscription is inactive")
		}
		filter, err := i.workflowWaitFilter(program, state, spec.Event.Match)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		return i.workflowStepWork(program, state, path, WorkItemIntent{
			ProgramPath: path,
			Type:        WorkItemTypeWait,
			Automatic:   true,
			Effect:      EffectContract{Kind: EffectKindRead},
			Input: WorkItemPayload{Wait: &WaitWork{Request: WaitRequest{
				SubscriptionFrameID: frame.ID,
				Kind:                WaitKindEvent,
				Subscription:        subscription.Name,
				Signal:              subscription.Event,
				EventSource:         subscription.Source,
				Correlation:         subscription.Correlation.Clone(),
				CorrelationSchema:   subscription.CorrelationSchema.Clone(),
				DataSchema:          subscription.DataSchema.Clone(),
				Filter:              filter,
				Consume:             spec.Event.Consume,
			}}},
		})

	case spec.Channel != nil:
		channel, found := workflowChannelForName(program, spec.Channel.Channel)
		if !found {
			return workflowFailure(state, "workflow_wait_invalid", "workflow channel is unavailable")
		}
		if !workflowChannelAllows(
			channel.Readers,
			state.PendingDeclarationPath,
		) {
			return workflowFailure(state, "workflow_wait_denied", "workflow channel read is not allowed")
		}
		cursor := uint64(0)
		if spec.Channel.Cursor != nil {
			value, err := i.evaluate(*spec.Channel.Cursor, program, state)
			if err != nil {
				return workflowFailure(state, "workflow_wait_invalid", err.Error())
			}
			cursor, err = jsonutil.DecodeCanonicalValue[uint64](value)
			if err != nil {
				return workflowFailure(
					state,
					"workflow_wait_invalid",
					"workflow channel cursor must be a non-negative integer",
				)
			}
		}
		filter, err := i.workflowWaitFilter(program, state, spec.Channel.Match)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		return i.workflowStepWork(program, state, path, WorkItemIntent{
			ProgramPath: path,
			Type:        WorkItemTypeWait,
			Automatic:   true,
			Effect:      EffectContract{Kind: EffectKindRead},
			Input: WorkItemPayload{Wait: &WaitWork{Request: WaitRequest{
				Kind:       WaitKindChannel,
				Channel:    channel.Name,
				Cursor:     cursor,
				Consume:    spec.Channel.Consume,
				DataSchema: channel.Schema.Clone(),
				Filter:     filter,
			}}},
		})

	case spec.Completion != nil:
		value, err := i.evaluate(spec.Completion.Handle, program, state)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		handle, err := jsonutil.DecodeCanonicalValue[CompletionHandle](value)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", "workflow completion handle is invalid")
		}
		if err := handle.Validate(); err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		return i.workflowStepWork(program, state, path, WorkItemIntent{
			ProgramPath: path,
			Type:        WorkItemTypeWait,
			Automatic:   true,
			Effect:      EffectContract{Kind: EffectKindRead},
			Input: WorkItemPayload{Wait: &WaitWork{Request: WaitRequest{
				Kind:       WaitKindChild,
				Completion: &handle,
			}}},
		})

	case spec.Human != nil:
		users, err := i.workflowStringValues(program, state, spec.Human.Users)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		roles, err := i.workflowStringValues(program, state, spec.Human.Roles)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		assignees := WaitAssignees{Users: users, Roles: roles}
		if err := assignees.Validate(); err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		request, err := i.evaluate(spec.Human.Request, program, state)
		if err != nil {
			return workflowFailure(state, "workflow_wait_invalid", err.Error())
		}
		summary := jsonutil.MustCanonicalValue(struct {
			Assignees WaitAssignees           `json:"assignees"`
			Request   jsonutil.CanonicalValue `json:"request"`
		}{
			Assignees: assignees,
			Request:   request,
		})
		return i.workflowStepWork(program, state, path, WorkItemIntent{
			ProgramPath: path,
			Type:        WorkItemTypeWait,
			Automatic:   true,
			Effect:      EffectContract{Kind: EffectKindRead},
			Input: WorkItemPayload{Wait: &WaitWork{Request: WaitRequest{
				Kind:               WaitKindHuman,
				Summary:            summary,
				Request:            request,
				Assignees:          &assignees,
				InputSchema:        spec.Human.ResponseSchema.Clone(),
				AllowedResolutions: []WaitResolution{WaitResolutionRespond},
			}}},
		})

	default:
		return workflowFailure(state, "workflow_wait_invalid", "workflow wait is unavailable")
	}
}

func (i *WorkflowInterpreter) emit(
	program WorkflowProgram,
	state WorkflowState,
	path string,
	spec WorkflowEmit,
) (ProgramTransition, error) {
	data, err := i.evaluate(spec.Data, program, state)
	if err != nil {
		return workflowFailure(state, "workflow_emit_invalid", err.Error())
	}
	correlation := jsonutil.MustCanonicalValue(nil)
	if spec.Correlation != nil {
		correlation, err = i.evaluate(*spec.Correlation, program, state)
		if err != nil {
			return workflowFailure(state, "workflow_emit_invalid", err.Error())
		}
	}
	key := ""
	if spec.DeduplicationKey != nil {
		key, err = i.stringValue(*spec.DeduplicationKey, program, state)
		if err != nil {
			return workflowFailure(state, "workflow_emit_invalid", err.Error())
		}
	}

	payload := EmitWork{
		Destination:      spec.Destination,
		Kind:             spec.Kind,
		Data:             data,
		Correlation:      correlation,
		DeduplicationKey: key,
	}
	switch {
	case spec.Destination.Channel != "":
		channel, found := workflowChannelForName(program, spec.Destination.Channel)
		if !found {
			return workflowFailure(state, "workflow_emit_invalid", "workflow channel is unavailable")
		}
		if !workflowChannelAllows(
			channel.Writers,
			state.PendingDeclarationPath,
		) {
			return workflowFailure(state, "workflow_emit_denied", "workflow channel write is not allowed")
		}
		payload.DataSchema = channel.Schema.Clone()
		payload.MaxMessages = channel.MaxMessages
		payload.MaxBytes = channel.MaxBytes

	case spec.Destination.Event != "":
		event, found := workflowEventForName(program, spec.Destination.Event)
		if !found {
			return workflowFailure(state, "workflow_emit_invalid", "workflow event is unavailable")
		}
		payload.EventSource = event.Source
		payload.DataSchema = event.Schema.Clone()
		payload.CorrelationSchema = event.CorrelationSchema.Clone()

	default:
		return workflowFailure(state, "workflow_emit_invalid", "workflow emit destination is unavailable")
	}

	return i.workflowStepWork(program, state, path, WorkItemIntent{
		ProgramPath: path,
		Type:        WorkItemTypeEmit,
		Automatic:   true,
		Effect:      EffectContract{Kind: EffectKindRead},
		Input:       WorkItemPayload{Emit: &payload},
	})
}

func (i *WorkflowInterpreter) workflowStringValues(
	program WorkflowProgram,
	state WorkflowState,
	value *WorkflowValue,
) ([]string, error) {
	if value == nil {
		return nil, nil
	}
	resolved, err := i.evaluate(*value, program, state)
	if err != nil {
		return nil, err
	}
	values, err := jsonutil.DecodeCanonicalValue[[]string](resolved)
	if err != nil {
		return nil, errors.New("workflow human assignees must be string arrays")
	}
	for _, current := range values {
		if strings.TrimSpace(current) == "" || strings.TrimSpace(current) != current {
			return nil, errors.New("workflow human assignee is invalid")
		}
	}
	return values, nil
}

func (i *WorkflowInterpreter) workflowStepWork(
	program WorkflowProgram,
	state WorkflowState,
	path string,
	intent WorkItemIntent,
) (ProgramTransition, error) {
	step, err := workflowStepForPath(program.Root, path)
	if err != nil {
		return workflowFailure(state, "workflow_step_invalid", err.Error())
	}
	claims, err := i.workflowResourceClaims(program, state, step)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_resource_claim_invalid",
			err.Error(),
		)
	}
	intent.Claims = claims
	if err := i.applyWorkflowStepEffectPolicy(
		program,
		state,
		step,
		&intent,
	); err != nil {
		return workflowFailure(
			state,
			"workflow_effect_invalid",
			err.Error(),
		)
	}
	return i.finalizeWorkflowStepWork(
		program,
		state,
		path,
		step,
		intent,
	)
}

func (i *WorkflowInterpreter) applyWorkflowStepEffectPolicy(
	program WorkflowProgram,
	state WorkflowState,
	step WorkflowStep,
	intent *WorkItemIntent,
) error {
	if intent == nil {
		return errors.New("workflow WorkItem intent is unavailable")
	}
	if step.Effect != nil && step.Effect.Reconcile != nil {
		plan := WorkflowEffectPlan{
			Reconcile: step.Effect.Reconcile,
		}
		if err := plan.Validate(); err != nil {
			return err
		}
		intent.EffectPlan = &plan
	}
	if program.Scope.Cleanup {
		intent.Cleanup = true
	}
	if program.Scope.Saga != nil && step.Effect != nil &&
		step.Effect.Compensate != nil {
		intent.SagaID = program.Scope.Saga.ID
		intent.CompensationPolicy = program.Scope.Saga.CompensationPolicy
		if intent.EffectPlan == nil {
			intent.EffectPlan = &WorkflowEffectPlan{}
		}
		intent.EffectPlan.Compensate = cloneWorkflowBlock(step.Effect.Compensate)
	}

	return nil
}

func (i *WorkflowInterpreter) applyWorkflowStepWorkBudget(
	step WorkflowStep,
	intent *WorkItemIntent,
) error {
	if intent == nil {
		return errors.New("workflow WorkItem intent is unavailable")
	}
	intent.Retry = cloneWorkflowRetryPolicy(step.Retry)
	if step.Limits == nil {
		return nil
	}
	if intent.Budget == nil {
		budget := cloneExecutionBudget(*step.Limits)
		intent.Budget = &budget
		return nil
	}
	budget, err := narrowExecutionBudget(
		*intent.Budget,
		*step.Limits,
	)
	if err != nil {
		return err
	}
	intent.Budget = &budget
	return nil
}

func (i *WorkflowInterpreter) finalizeWorkflowStepWork(
	program WorkflowProgram,
	state WorkflowState,
	path string,
	step WorkflowStep,
	intent WorkItemIntent,
) (ProgramTransition, error) {
	if err := i.applyWorkflowStepWorkBudget(step, &intent); err != nil {
		return workflowFailure(state, "workflow_limit_invalid", err.Error())
	}
	return workflowWork(state, path, intent)
}

func (i *WorkflowInterpreter) workflowResourceClaims(
	program WorkflowProgram,
	state WorkflowState,
	step WorkflowStep,
) ([]ResourceClaim, error) {
	if len(step.Claims) == 0 {
		return nil, nil
	}

	resources := make(
		map[string]WorkflowResourceDefinition,
		len(program.Resources),
	)
	for _, resource := range program.Resources {
		resources[resource.Name] = resource
	}

	output := make([]ResourceClaim, 0, len(step.Claims))
	for _, template := range step.Claims {
		resource, found := resources[template.Resource]
		if !found {
			return nil, fmt.Errorf(
				"workflow resource %q is unavailable",
				template.Resource,
			)
		}
		claim := ResourceClaim{
			Resource: template.Resource,
			Units:    template.Units,
		}
		if template.Key != nil {
			key, err := i.stringValue(
				*template.Key,
				program,
				state,
			)
			if err != nil {
				return nil, err
			}
			if strings.TrimSpace(key) == "" ||
				strings.TrimSpace(key) != key {
				return nil, errors.New(
					"workflow resource claim key must be a non-empty normalized string",
				)
			}
			claim.Key = key
		}
		if resource.Keyed && claim.Key == "" {
			return nil, fmt.Errorf(
				"keyed workflow resource %q has no key",
				resource.Name,
			)
		}
		if !resource.Keyed && claim.Key != "" {
			return nil, fmt.Errorf(
				"non-keyed workflow resource %q has a key",
				resource.Name,
			)
		}
		output = append(output, claim)
	}
	return output, nil
}

func workflowEventForName(
	program WorkflowProgram,
	name string,
) (WorkflowEventContract, bool) {
	for _, event := range program.Events {
		if event.Name == name {
			return event, true
		}
	}
	return WorkflowEventContract{}, false
}

func workflowChannelForName(
	program WorkflowProgram,
	name string,
) (WorkflowChannel, bool) {
	for _, channel := range program.Channels {
		if channel.Name == name {
			return channel, true
		}
	}
	return WorkflowChannel{}, false
}

func workflowSubscriptionForName(
	state WorkflowState,
	name string,
) (WorkflowSubscriptionState, bool) {
	for _, subscription := range state.Subscriptions {
		if subscription.Name == name {
			return subscription, true
		}
	}
	return WorkflowSubscriptionState{}, false
}

func workflowChannelAllows(
	allowed []string,
	path string,
) bool {
	if len(allowed) == 0 {
		return true
	}
	return slices.Contains(allowed, path)
}

func cloneWorkflowRetryPolicy(value *RetryPolicy) *RetryPolicy {
	if value == nil {
		return nil
	}
	output := *value
	output.Match.Categories = append([]ErrorCategory(nil), value.Match.Categories...)
	output.Match.Codes = append([]string(nil), value.Match.Codes...)
	output.Match.EffectStates = append([]EffectState(nil), value.Match.EffectStates...)
	output.Match.Schema = value.Match.Schema.Clone()
	if value.Match.Retryable != nil {
		copyValue := *value.Match.Retryable
		output.Match.Retryable = &copyValue
	}
	return &output
}

func cloneWorkflowValue(value WorkflowValue) WorkflowValue {
	output := value
	output.Literal = value.Literal.Clone()
	output.Object = make([]WorkflowValuePair, len(value.Object))
	for index := range value.Object {
		output.Object[index] = WorkflowValuePair{
			Key:   value.Object[index].Key,
			Value: cloneWorkflowValue(value.Object[index].Value),
		}
	}
	output.Array = make([]WorkflowValue, len(value.Array))
	for index := range value.Array {
		output.Array[index] = cloneWorkflowValue(value.Array[index])
	}
	return output
}

func cloneWorkflowStepOutcomes(
	values []WorkflowStepOutcome,
) []WorkflowStepOutcome {
	output := make([]WorkflowStepOutcome, len(values))
	for index := range values {
		output[index] = cloneWorkflowStepOutcome(values[index])
	}
	return output
}

func cloneWorkflowSubscriptionStates(
	values []WorkflowSubscriptionState,
) []WorkflowSubscriptionState {
	output := make([]WorkflowSubscriptionState, len(values))
	for index := range values {
		output[index] = WorkflowSubscriptionState{
			Name:              values[index].Name,
			Event:             values[index].Event,
			Source:            values[index].Source,
			OwnerFrameID:      values[index].OwnerFrameID,
			Correlation:       values[index].Correlation.Clone(),
			CorrelationSchema: values[index].CorrelationSchema.Clone(),
			DataSchema:        values[index].DataSchema.Clone(),
			Filter:            cloneWorkflowWaitFilter(values[index].Filter),
			Retention:         values[index].Retention,
			Capacity:          values[index].Capacity,
			MaxBytes:          values[index].MaxBytes,
			ActivatedAt:       values[index].ActivatedAt,
			Accepted:          append([]WorkflowSubscriptionEvent(nil), values[index].Accepted...),
			Bytes:             values[index].Bytes,
		}
	}
	return output
}

func cloneWorkflowWaitFilter(
	value *WorkflowWaitFilter,
) *WorkflowWaitFilter {
	if value == nil {
		return nil
	}
	output := &WorkflowWaitFilter{
		Filters:  make([]WorkflowValue, len(value.Filters)),
		Input:    value.Input.Clone(),
		State:    value.State.Clone(),
		Messages: value.Messages.Clone(),
		Steps:    cloneWorkflowStepOutcomes(value.Steps),
		Scope:    cloneWorkflowScopeContext(value.Scope),
		Time:     value.Time,
	}
	for index := range value.Filters {
		output.Filters[index] = cloneWorkflowValue(value.Filters[index])
	}
	return output
}
