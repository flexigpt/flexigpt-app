package session

import (
	"context"
	"errors"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// Runtime is the thin V2 transport adapter over basesession.Runtime.
// It owns no independent normal-session business state or orchestration loop.
type Runtime struct {
	base *basesession.Runtime
}

func NewAdapter(base *basesession.Runtime) (*Runtime, error) {
	if base == nil {
		return nil, errors.New("base session runtime is required")
	}
	return &Runtime{base: base}, nil
}

func NewRuntime(dependencies RuntimeDependencies) (*Runtime, error) {
	switch {
	case dependencies.Preparation == nil:
		return nil, errors.New("session runtime requires a submission preparer")
	case dependencies.Operations == nil:
		return nil, errors.New("session runtime requires an operation preparer")
	case dependencies.Templates == nil:
		return nil, errors.New("session runtime requires a user-message Skill template preparer")
	case dependencies.Model == nil:
		return nil, errors.New("session runtime requires a model executor")
	case dependencies.Tools == nil:
		return nil, errors.New("session runtime requires a Tool executor")
	case dependencies.Skills == nil:
		return nil, errors.New("session runtime requires a Skill session controller")
	case dependencies.Apps == nil:
		return nil, errors.New("session runtime requires an App executor")
	case dependencies.Diagnostics == nil:
		return nil, errors.New("session runtime requires a diagnostic sink")
	case dependencies.Attachments == nil:
		return nil, errors.New("session runtime requires an attachment preparer")
	}

	baseDeps := basesession.RuntimeDependencies{
		Preparation: submissionPreparerAdapter{inner: dependencies.Preparation},
		Operations:  operationPreparerAdapter{inner: dependencies.Operations},
		Model:       modelExecutorAdapter{inner: dependencies.Model},
		Templates:   templatePreparerAdapter{inner: dependencies.Templates},
		Tools:       toolExecutorAdapter{inner: dependencies.Tools},
		Skills:      skillControllerAdapter{inner: dependencies.Skills},
		Apps:        appExecutorAdapter{inner: dependencies.Apps},
		Attachments: attachmentPreparerAdapter{inner: dependencies.Attachments},
		Diagnostics: diagnosticSinkAdapter{inner: dependencies.Diagnostics},
		Clock:       dependencies.Clock,
		IDs:         dependencies.IDs,
	}
	if dependencies.InstructionSkills != nil {
		baseDeps.InstructionSkills = instructionPreviewerAdapter{inner: dependencies.InstructionSkills}
	}
	if dependencies.Events != nil {
		baseDeps.Events = eventPublisherAdapter{inner: dependencies.Events}
	}
	if dependencies.BaseCheckpoints != nil {
		baseDeps.Checkpoints = dependencies.BaseCheckpoints
	} else if dependencies.Checkpoints != nil {
		baseDeps.Checkpoints = checkpointSinkAdapter{inner: dependencies.Checkpoints}
	}
	if dependencies.BaseRecovery != nil {
		baseDeps.Recovery = dependencies.BaseRecovery
	}

	baseRuntime, err := basesession.NewRuntime(baseDeps)
	if err != nil {
		return nil, err
	}
	return &Runtime{base: baseRuntime}, nil
}

func (r *Runtime) Base() *basesession.Runtime {
	if r == nil {
		return nil
	}
	return r.base
}

func (r *Runtime) Restore(ctx context.Context) error {
	if r == nil || r.base == nil {
		return basesession.ErrRuntimeClosed
	}
	return r.base.Restore(ctx)
}

func (r *Runtime) Close() {
	if r == nil || r.base == nil {
		return
	}
	r.base.Close()
}

func (r *Runtime) Subscribe(buffer int) (events <-chan RuntimeEvent, unsubscribe func()) {
	if buffer < 1 {
		buffer = 64
	}
	out := make(chan RuntimeEvent, buffer)
	if r == nil || r.base == nil {
		close(out)
		return out, func() {}
	}

	baseEvents, baseUnsub := r.base.Subscribe(buffer)
	stop := make(chan struct{})
	var stopOnce sync.Once
	unsubscribe = func() {
		stopOnce.Do(func() {
			close(stop)
			baseUnsub()
		})
	}

	go func() {
		defer close(out)
		for {
			select {
			case <-stop:
				return
			case ev, open := <-baseEvents:
				if !open {
					return
				}
				select {
				case out <- v2RuntimeEventFromBase(ev):
				case <-stop:
					return
				}
			}
		}
	}()

	return out, unsubscribe
}

func (r *Runtime) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request UserMessageSkillTemplatePreparationRequest,
) (UserMessageSkillTemplateResult, error) {
	if r == nil || r.base == nil {
		return UserMessageSkillTemplateResult{}, basesession.ErrRuntimeClosed
	}
	res, err := r.base.PrepareUserMessageSkillTemplate(
		ctx,
		basesession.UserMessageSkillTemplatePreparationRequest{
			SessionID: basesession.SessionID(request.SessionID),
			Skill: basesession.ArtifactSelection{
				RootID:           request.Skill.RootID,
				ArtifactID:       request.Skill.ArtifactID,
				ExpectedRevision: uint64(request.Skill.ExpectedRevision),
				ExpectedDigest:   request.Skill.ExpectedDigest,
			},
			Arguments: request.Arguments,
		},
	)
	if err != nil {
		return UserMessageSkillTemplateResult{}, err
	}
	return UserMessageSkillTemplateResult{
		Skill: ArtifactReference{
			RootID:     res.Skill.RootID,
			ArtifactID: res.Skill.ArtifactID,
		},
		Text: res.Text,
	}, nil
}

func (r *Runtime) PreviewInstructionSkill(
	ctx context.Context,
	request InstructionSkillPreviewRequest,
) (InstructionSkillPreviewResult, error) {
	if r == nil || r.base == nil {
		return InstructionSkillPreviewResult{}, basesession.ErrRuntimeClosed
	}
	res, err := r.base.PreviewInstructionSkill(
		ctx,
		basesession.InstructionSkillPreviewRequest{
			Skill: basesession.ArtifactSelection{
				RootID:           request.Skill.RootID,
				ArtifactID:       request.Skill.ArtifactID,
				ExpectedRevision: uint64(request.Skill.ExpectedRevision),
				ExpectedDigest:   request.Skill.ExpectedDigest,
			},
			Arguments: request.Arguments,
		},
	)
	if err != nil {
		return InstructionSkillPreviewResult{}, err
	}
	return InstructionSkillPreviewResult{
		Skill: ArtifactReference{
			RootID:     res.Skill.RootID,
			ArtifactID: res.Skill.ArtifactID,
		},
		Text: res.Text,
	}, nil
}

func (r *Runtime) CreateSession(
	ctx context.Context,
	command CreateSessionCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	defaults, err := baseConfigurationFromV2(command.Configuration)
	if err != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			Message:   err.Error(),
		}, nil
	}
	receipt, err := r.base.CreateSession(ctx, basesession.CreateSessionCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		Title:     command.Title,
		Defaults:  defaults,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) UpdateSessionConfiguration(
	ctx context.Context,
	command UpdateSessionConfigurationCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	defaults, err := baseConfigurationFromV2(command.Configuration)
	if err != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			Message:   err.Error(),
		}, nil
	}
	receipt, err := r.base.UpdateSessionConfiguration(ctx, basesession.UpdateSessionConfigurationCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		Defaults:  defaults,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) RenameSession(
	ctx context.Context,
	command RenameSessionCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.RenameSession(ctx, basesession.RenameSessionCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		Title:     command.Title,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) DeleteSession(
	ctx context.Context,
	command DeleteSessionCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.DeleteSession(ctx, basesession.DeleteSessionCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) StartRun(
	ctx context.Context,
	command StartRunCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	input, err := baseUserInputFromV2(command.Input)
	if err != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			RunID:     command.RunID,
			Message:   err.Error(),
		}, nil
	}
	var defaults *basesession.SessionConfiguration
	if command.Configuration != nil {
		converted, cfgErr := baseConfigurationFromV2(*command.Configuration)
		if cfgErr != nil {
			return &CommandReceipt{
				CommandID: command.Meta.ID,
				SessionID: command.SessionID,
				RunID:     command.RunID,
				Message:   cfgErr.Error(),
			}, nil
		}
		defaults = &converted
	}
	var limits *basesession.TurnLimits
	if command.Limits != nil {
		limits = &basesession.TurnLimits{
			MaxModelOperations: command.Limits.MaxModelOperations,
			MaxToolAttempts:    command.Limits.MaxToolAttempts,
		}
	}
	receipt, err := r.base.StartTurn(ctx, basesession.StartTurnCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
		Input:     input,
		Defaults:  defaults,
		Limits:    limits,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) UpdateContinuationInput(
	ctx context.Context,
	command UpdateContinuationInputCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	input, err := baseContinuationFromV2(command.Input)
	if err != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			RunID:     command.RunID,
			Message:   err.Error(),
		}, nil
	}
	var expectedRev *basesession.Revision
	if command.ExpectedInputRevision != nil {
		v := basesession.Revision(*command.ExpectedInputRevision)
		expectedRev = &v
	}
	receipt, err := r.base.UpdateContinuationInput(ctx, basesession.UpdateContinuationInputCommand{
		Meta:                  baseCommandMetaFromV2(command.Meta),
		SessionID:             basesession.SessionID(command.SessionID),
		TurnID:                basesession.TurnID(command.RunID),
		ExpectedInputRevision: expectedRev,
		Input:                 input,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) ContinueRun(
	ctx context.Context,
	command ContinueRunCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.ContinueTurn(ctx, basesession.ContinueTurnCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) ExecuteCalls(
	ctx context.Context,
	command ExecuteCallsCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	callIDs := make([]basesession.ToolCallID, len(command.CallIDs))
	for i, id := range command.CallIDs {
		callIDs[i] = basesession.ToolCallID(id)
	}
	receipt, err := r.base.ExecuteCalls(ctx, basesession.ExecuteCallsCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
		CallIDs:   callIDs,
		Continue:  command.Continue,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) RetryCall(
	ctx context.Context,
	command RetryCallCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.RetryCall(ctx, basesession.RetryCallCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
		CallID:    basesession.ToolCallID(command.CallID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) SkipCall(
	ctx context.Context,
	command SkipCallCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.SkipCall(ctx, basesession.SkipCallCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
		CallID:    basesession.ToolCallID(command.CallID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) CompleteCallAsError(
	ctx context.Context,
	command CompleteCallAsErrorCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.CompleteCallAsError(ctx, basesession.CompleteCallAsErrorCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
		CallID:    basesession.ToolCallID(command.CallID),
		Error:     command.Error,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) ResolveWait(
	ctx context.Context,
	command ResolveWaitCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	input, inputErr := jsonutil.CanonicalValueFrom(command.Input)
	if inputErr != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			RunID:     command.RunID,
			Message:   inputErr.Error(),
		}, nil
	}
	receipt, err := r.base.ResolveWait(ctx, basesession.ResolveWaitCommand{
		Meta:       baseCommandMetaFromV2(command.Meta),
		SessionID:  basesession.SessionID(command.SessionID),
		TurnID:     basesession.TurnID(command.RunID),
		WaitID:     basesession.WaitID(command.WaitID),
		Resolution: basesession.WaitResolution(command.Resolution),
		Input:      input,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) SetAutomationHold(
	ctx context.Context,
	command SetAutomationHoldCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.SetAutomationHold(ctx, basesession.SetAutomationHoldCommand{
		Meta:         baseCommandMetaFromV2(command.Meta),
		SessionID:    basesession.SessionID(command.SessionID),
		TurnID:       basesession.TurnID(command.RunID),
		Tools:        command.Tools,
		Continuation: command.Continuation,
		Enabled:      command.Enabled,
		Scope:        basesession.AutomationHoldScope(command.Scope),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) PauseRun(
	ctx context.Context,
	command PauseRunCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.PauseTurn(ctx, basesession.PauseTurnCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) ResumeRun(
	ctx context.Context,
	command ResumeRunCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.ResumeTurn(ctx, basesession.ResumeTurnCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) CancelRun(
	ctx context.Context,
	command CancelRunCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.CancelTurn(ctx, basesession.CancelTurnCommand{
		Meta:      baseCommandMetaFromV2(command.Meta),
		SessionID: basesession.SessionID(command.SessionID),
		TurnID:    basesession.TurnID(command.RunID),
		Reason:    command.Reason,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) EditAndResend(
	ctx context.Context,
	command EditAndResendCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	input, err := baseUserInputFromV2(command.Input)
	if err != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			RunID:     command.RunID,
			Message:   err.Error(),
		}, nil
	}
	var defaults *basesession.SessionConfiguration
	if command.Configuration != nil {
		converted, cfgErr := baseConfigurationFromV2(*command.Configuration)
		if cfgErr != nil {
			return &CommandReceipt{
				CommandID: command.Meta.ID,
				SessionID: command.SessionID,
				RunID:     command.RunID,
				Message:   cfgErr.Error(),
			}, nil
		}
		defaults = &converted
	}
	var limits *basesession.TurnLimits
	if command.Limits != nil {
		limits = &basesession.TurnLimits{
			MaxModelOperations: command.Limits.MaxModelOperations,
			MaxToolAttempts:    command.Limits.MaxToolAttempts,
		}
	}
	carried := make([]basesession.ToolResultID, len(command.CarryForwardToolResultIDs))
	for i, id := range command.CarryForwardToolResultIDs {
		carried[i] = basesession.ToolResultID(id)
	}
	receipt, err := r.base.EditAndResend(ctx, basesession.EditAndResendCommand{
		Meta:                      baseCommandMetaFromV2(command.Meta),
		SessionID:                 basesession.SessionID(command.SessionID),
		ReplaceMessageID:          basesession.MessageID(command.ReplaceMessageID),
		TurnID:                    basesession.TurnID(command.RunID),
		Input:                     input,
		CarryForwardToolResultIDs: carried,
		Defaults:                  defaults,
		Limits:                    limits,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) OpenAppView(
	ctx context.Context,
	command OpenAppViewCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	receipt, err := r.base.OpenAppView(ctx, basesession.OpenAppViewCommand{
		Meta:          baseCommandMetaFromV2(command.Meta),
		SessionID:     basesession.SessionID(command.SessionID),
		TurnID:        basesession.TurnID(command.RunID),
		AppInstanceID: basesession.AppInstanceID(command.AppInstanceID),
		ViewID:        basesession.AppViewID(command.ViewID),
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) ExecuteAppTool(
	ctx context.Context,
	command ExecuteAppToolCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	arguments, argumentsErr := jsonutil.CanonicalValueFrom(command.Arguments)
	if argumentsErr != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			RunID:     command.RunID,
			Message:   argumentsErr.Error(),
		}, nil
	}
	receipt, err := r.base.ExecuteAppTool(ctx, basesession.ExecuteAppToolCommand{
		Meta:          baseCommandMetaFromV2(command.Meta),
		SessionID:     basesession.SessionID(command.SessionID),
		TurnID:        basesession.TurnID(command.RunID),
		AppInstanceID: basesession.AppInstanceID(command.AppInstanceID),
		ViewID:        basesession.AppViewID(command.ViewID),
		ToolName:      command.ToolName,
		Arguments:     arguments,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) StageAppContext(
	ctx context.Context,
	command StageAppContextCommand,
) (*CommandReceipt, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	update, err := baseAppContextUpdateFromV2(command.Update)
	if err != nil {
		return &CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			RunID:     command.RunID,
			Message:   err.Error(),
		}, nil
	}
	receipt, err := r.base.StageAppContext(ctx, basesession.StageAppContextCommand{
		Meta:          baseCommandMetaFromV2(command.Meta),
		SessionID:     basesession.SessionID(command.SessionID),
		TurnID:        basesession.TurnID(command.RunID),
		AppInstanceID: basesession.AppInstanceID(command.AppInstanceID),
		ViewID:        basesession.AppViewID(command.ViewID),
		Update:        update,
	})
	return v2CommandReceiptFromBase(receipt), err
}

func (r *Runtime) ReadAppResource(
	ctx context.Context,
	request ReadAppResourceRequest,
) (AppResourceReadResult, error) {
	if r == nil || r.base == nil {
		return AppResourceReadResult{}, basesession.ErrRuntimeClosed
	}
	res, err := r.base.ReadAppResource(ctx, basesession.ReadAppResourceRequest{
		SessionID:     basesession.SessionID(request.SessionID),
		TurnID:        basesession.TurnID(request.RunID),
		AppInstanceID: basesession.AppInstanceID(request.AppInstanceID),
		ViewID:        basesession.AppViewID(request.ViewID),
		ResourceURI:   request.ResourceURI,
	})
	if err != nil {
		return AppResourceReadResult{}, err
	}
	return AppResourceReadResult{
		Content: jsonutil.RawMessageFromCanonical(res.Content),
	}, nil
}

func (r *Runtime) GetSession(ctx context.Context, id SessionID) (Session, error) {
	if r == nil || r.base == nil {
		return Session{}, basesession.ErrRuntimeClosed
	}
	baseSess, err := r.base.GetSession(ctx, basesession.SessionID(id))
	if err != nil {
		return Session{}, err
	}
	return v2SessionFromBase(baseSess)
}

func (r *Runtime) GetSessionSnapshot(ctx context.Context, id SessionID) (SessionSnapshot, error) {
	if r == nil || r.base == nil {
		return SessionSnapshot{}, basesession.ErrRuntimeClosed
	}
	baseSnap, err := r.base.GetSessionSnapshot(ctx, basesession.SessionID(id))
	if err != nil {
		return SessionSnapshot{}, err
	}
	v2Sess, err := v2SessionFromBase(baseSnap.Session)
	if err != nil {
		return SessionSnapshot{}, err
	}
	runs := make([]Run, 0, len(baseSnap.Turns))
	for _, turn := range baseSnap.Turns {
		run, runErr := v2RunFromBaseTurn(turn)
		if runErr != nil {
			return SessionSnapshot{}, runErr
		}
		runs = append(runs, run)
	}
	return SessionSnapshot{
		Session:  v2Sess,
		Runs:     runs,
		Sequence: baseSnap.Sequence,
	}, nil
}

func (r *Runtime) GetRunSnapshot(ctx context.Context, id RunID) (RunSnapshot, error) {
	if r == nil || r.base == nil {
		return RunSnapshot{}, basesession.ErrRuntimeClosed
	}
	baseSnap, err := r.base.GetTurnSnapshot(ctx, basesession.TurnID(id))
	if err != nil {
		return RunSnapshot{}, err
	}
	run, err := v2RunFromBaseTurn(baseSnap.Turn)
	if err != nil {
		return RunSnapshot{}, err
	}
	return RunSnapshot{
		SessionID:       SessionID(baseSnap.SessionID),
		SessionRevision: Revision(baseSnap.SessionRevision),
		Run:             run,
	}, nil
}

func (r *Runtime) ListSessions(ctx context.Context) ([]SessionListItem, error) {
	if r == nil || r.base == nil {
		return nil, basesession.ErrRuntimeClosed
	}
	items, err := r.base.ListSessions(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]SessionListItem, len(items))
	for i, item := range items {
		active := make([]RunID, len(item.ActiveTurns))
		for j, id := range item.ActiveTurns {
			active[j] = RunID(id)
		}
		out[i] = SessionListItem{
			ID:         SessionID(item.ID),
			Revision:   Revision(item.Revision),
			Title:      item.Title,
			UpdatedAt:  item.UpdatedAt,
			ActiveRuns: active,
		}
	}
	return out, nil
}
