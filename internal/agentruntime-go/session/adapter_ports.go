package session

import (
	"context"
	"encoding/json"
	"errors"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type submissionPreparerAdapter struct {
	inner SubmissionPreparer
}

func (a submissionPreparerAdapter) PrepareSubmission(
	ctx context.Context,
	request basesession.SubmissionPreparationRequest,
) (basesession.PreparedSubmission, error) {
	cfg, err := v2ConfigurationFromBase(request.Defaults)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	prepared, err := a.inner.PrepareSubmission(ctx, SubmissionPreparationRequest{
		SessionID:            SessionID(request.SessionID),
		Configuration:        cfg,
		Input:                v2UserInputFromBase(request.Input),
		OperationID:          OperationID(request.OperationID),
		PersistConfiguration: request.PersistConfiguration,
	})
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	baseCfg, err := baseConfigurationFromV2(prepared.Configuration)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	baseInput, err := baseUserInputFromV2(prepared.Input)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	baseInput.Attachments = jsonutil.CloneJSONInValue(request.Input.Attachments)
	return basesession.PreparedSubmission{
		Defaults:             baseCfg,
		Input:                baseInput,
		PersistConfiguration: prepared.PersistConfiguration,
	}, nil
}

type operationPreparerAdapter struct {
	inner ModelOperationPreparer
}

func (a operationPreparerAdapter) PrepareModelOperation(
	ctx context.Context,
	request basesession.ModelOperationPreparationRequest,
) (basesession.OperationPreparation, error) {
	cfg, err := v2ConfigurationFromBase(request.Defaults)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	prepared, err := a.inner.PrepareModelOperation(ctx, ModelOperationPreparationRequest{
		SessionID:            SessionID(request.SessionID),
		RunID:                RunID(request.TurnID),
		OperationID:          OperationID(request.OperationID),
		Configuration:        cfg,
		History:              v2TranscriptMessagesFromBase(request.History),
		Current:              v2TranscriptMessageFromBase(request.Current),
		ContinuationRevision: Revision(request.ContinuationRevision),
	})
	if err != nil {
		var failure *OperationPreparationFailureError
		if errors.As(err, &failure) && failure != nil {
			summary, _ := jsonutil.TranslateJSON[basesession.OperationResolutionSummary](failure.Summary)
			return basesession.OperationPreparation{}, &basesession.OperationPreparationFailureError{
				Code:    failure.Code,
				Message: failure.Message,
				Summary: summary,
				Cause:   failure.Cause,
			}
		}
		return basesession.OperationPreparation{}, err
	}
	basePrep, err := jsonutil.TranslateJSON[basesession.OperationPreparation](prepared)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	basePrep.Private = prepared.Private
	return basePrep, nil
}

type modelExecutorAdapter struct {
	inner ModelExecutor
}

func (a modelExecutorAdapter) ExecuteModel(
	ctx context.Context,
	req basesession.ModelExecutionRequest,
	stream basesession.ModelStream,
) (basesession.ModelExecutionResult, error) {
	cfg, err := v2ConfigurationFromBase(req.Defaults)
	if err != nil {
		return basesession.ModelExecutionResult{}, err
	}
	prep, err := jsonutil.TranslateJSON[OperationPreparation](req.Preparation)
	if err != nil {
		return basesession.ModelExecutionResult{}, err
	}
	prep.Private = req.Preparation.Private

	result, err := a.inner.ExecuteModel(
		ctx,
		ModelExecutionRequest{
			SessionID:      SessionID(req.SessionID),
			RunID:          RunID(req.TurnID),
			OperationID:    OperationID(req.OperationID),
			Configuration:  cfg,
			History:        v2TranscriptMessagesFromBase(req.History),
			Current:        v2TranscriptMessageFromBase(req.Current),
			SkillSessionID: req.SkillSessionID,
			Preparation:    prep,
		},
		ModelStream{
			OnText:     stream.OnText,
			OnThinking: stream.OnThinking,
		},
	)
	baseRes, transErr := jsonutil.TranslateJSON[basesession.ModelExecutionResult](result)
	if transErr != nil {
		return basesession.ModelExecutionResult{}, transErr
	}
	baseRes.HydratedCurrentContext = append([]string(nil), result.HydratedCurrentContext...)
	return baseRes, err
}

type templatePreparerAdapter struct {
	inner UserMessageSkillTemplatePreparer
}

func (a templatePreparerAdapter) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request basesession.UserMessageSkillTemplatePreparationRequest,
) (basesession.UserMessageSkillTemplateResult, error) {
	res, err := a.inner.PrepareUserMessageSkillTemplate(ctx, UserMessageSkillTemplatePreparationRequest{
		SessionID: SessionID(request.SessionID),
		Skill: ArtifactSelection{
			RootID:           request.Skill.RootID,
			ArtifactID:       request.Skill.ArtifactID,
			ExpectedRevision: Revision(request.Skill.ExpectedRevision),
			ExpectedDigest:   request.Skill.ExpectedDigest,
		},
		Arguments: request.Arguments,
	})
	if err != nil {
		return basesession.UserMessageSkillTemplateResult{}, err
	}
	return basesession.UserMessageSkillTemplateResult{
		Skill: basesession.ArtifactReference{
			RootID:     res.Skill.RootID,
			ArtifactID: res.Skill.ArtifactID,
		},
		Text: res.Text,
	}, nil
}

type instructionPreviewerAdapter struct {
	inner InstructionSkillPreviewer
}

func (a instructionPreviewerAdapter) PreviewInstructionSkill(
	ctx context.Context,
	request basesession.InstructionSkillPreviewRequest,
) (basesession.InstructionSkillPreviewResult, error) {
	res, err := a.inner.PreviewInstructionSkill(ctx, InstructionSkillPreviewRequest{
		Skill: ArtifactSelection{
			RootID:           request.Skill.RootID,
			ArtifactID:       request.Skill.ArtifactID,
			ExpectedRevision: Revision(request.Skill.ExpectedRevision),
			ExpectedDigest:   request.Skill.ExpectedDigest,
		},
		Arguments: request.Arguments,
	})
	if err != nil {
		return basesession.InstructionSkillPreviewResult{}, err
	}
	return basesession.InstructionSkillPreviewResult{
		Skill: basesession.ArtifactReference{
			RootID:     res.Skill.RootID,
			ArtifactID: res.Skill.ArtifactID,
		},
		Text: res.Text,
	}, nil
}

type toolExecutorAdapter struct {
	inner ToolExecutor
}

func (a toolExecutorAdapter) EvaluateTool(
	ctx context.Context,
	req basesession.ToolExecutionRequest,
) (basesession.ToolEvaluation, error) {
	call, err := jsonutil.TranslateJSON[ToolCall](req.ToolCall)
	if err != nil {
		return basesession.ToolEvaluation{}, err
	}
	call.Authorization = jsonutil.CloneRaw(req.ToolCall.Authorization)
	attempt, err := jsonutil.TranslateJSON[ToolAttempt](req.Attempt)
	if err != nil {
		return basesession.ToolEvaluation{}, err
	}
	eval, err := a.inner.EvaluateTool(ctx, ToolExecutionRequest{
		SessionID:      SessionID(req.SessionID),
		RunID:          RunID(req.TurnID),
		ToolCall:       call,
		Attempt:        attempt,
		SkillSessionID: req.SkillSessionID,
		Authorization:  jsonutil.CloneRaw(req.Authorization),
	})
	if err != nil {
		return basesession.ToolEvaluation{}, err
	}
	out, err := jsonutil.TranslateJSON[basesession.ToolEvaluation](eval)
	if err != nil {
		return basesession.ToolEvaluation{}, err
	}
	out.Authorization = jsonutil.CloneRaw(eval.Authorization)
	if eval.Wait != nil && out.Wait != nil {
		out.Wait.ExecutorReference = eval.Wait.ExecutorReference
	}
	if eval.Result != nil && out.Result != nil && eval.Result.AppRoute != nil {
		route, routeErr := baseAppRouteFromV2(eval.Result.AppRoute)
		if routeErr != nil {
			return basesession.ToolEvaluation{}, routeErr
		}
		out.Result.AppRoute = route
	}
	return out, nil
}

func (a toolExecutorAdapter) ExecuteTool(
	ctx context.Context,
	req basesession.ToolExecutionRequest,
) (basesession.ToolExecutionResult, error) {
	call, err := jsonutil.TranslateJSON[ToolCall](req.ToolCall)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	call.Authorization = jsonutil.CloneRaw(req.ToolCall.Authorization)
	attempt, err := jsonutil.TranslateJSON[ToolAttempt](req.Attempt)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	res, err := a.inner.ExecuteTool(ctx, ToolExecutionRequest{
		SessionID:      SessionID(req.SessionID),
		RunID:          RunID(req.TurnID),
		ToolCall:       call,
		Attempt:        attempt,
		SkillSessionID: req.SkillSessionID,
		Authorization:  jsonutil.CloneRaw(req.Authorization),
	})
	out, transErr := jsonutil.TranslateJSON[basesession.ToolExecutionResult](res)
	if transErr != nil {
		return basesession.ToolExecutionResult{}, transErr
	}
	if res.AppRoute != nil {
		route, routeErr := baseAppRouteFromV2(res.AppRoute)
		if routeErr != nil {
			return basesession.ToolExecutionResult{}, routeErr
		}
		out.AppRoute = route
	}
	return out, err
}

func (a toolExecutorAdapter) ResolveToolWait(
	ctx context.Context,
	req basesession.ToolWaitResolutionRequest,
) (basesession.ToolWaitResolution, error) {
	wait, err := jsonutil.TranslateJSON[WaitingRequest](req.Wait)
	if err != nil {
		return basesession.ToolWaitResolution{}, err
	}
	call, err := jsonutil.TranslateJSON[ToolCall](req.ToolCall)
	if err != nil {
		return basesession.ToolWaitResolution{}, err
	}
	res, err := a.inner.ResolveToolWait(ctx, ToolWaitResolutionRequest{
		SessionID:         SessionID(req.SessionID),
		RunID:             RunID(req.TurnID),
		Wait:              wait,
		ToolCall:          call,
		Resolution:        WaitResolution(req.Resolution),
		Input:             json.RawMessage(jsonutil.CloneRaw(req.Input)),
		ExecutorReference: req.ExecutorReference,
	})
	if err != nil {
		return basesession.ToolWaitResolution{}, err
	}
	out, err := jsonutil.TranslateJSON[basesession.ToolWaitResolution](res)
	if err != nil {
		return basesession.ToolWaitResolution{}, err
	}
	out.Authorization = jsonutil.CloneRaw(res.Authorization)
	if res.Result != nil && out.Result != nil && res.Result.AppRoute != nil {
		route, routeErr := baseAppRouteFromV2(res.Result.AppRoute)
		if routeErr != nil {
			return basesession.ToolWaitResolution{}, routeErr
		}
		out.Result.AppRoute = route
	}
	return out, nil
}

func baseAppRouteFromV2(route *AppRoute) (*basesession.AppRoute, error) {
	if route == nil {
		return nil, nil
	}
	data, err := jsonutil.CanonicalValueFrom(route.Binding.Data)
	if err != nil {
		return nil, err
	}
	return &basesession.AppRoute{
		ServerID:    route.ServerID,
		ResourceURI: route.ResourceURI,
		Binding: basesession.ToolBinding{
			Kind: basesession.ToolBindingKind(route.Binding.Kind),
			Data: data,
		},
	}, nil
}

type skillControllerAdapter struct {
	inner SkillSessionController
}

func (a skillControllerAdapter) EnsureSkillSession(
	ctx context.Context,
	req basesession.SkillSessionRequest,
) (basesession.SkillSessionResult, error) {
	prep, err := jsonutil.TranslateJSON[OperationPreparation](req.Preparation)
	if err != nil {
		return basesession.SkillSessionResult{}, err
	}
	prep.Private = req.Preparation.Private
	enabled, _ := jsonutil.TranslateJSON[[]ArtifactReference](req.Enabled)
	active, _ := jsonutil.TranslateJSON[[]ArtifactReference](req.Active)

	res, err := a.inner.EnsureSkillSession(ctx, SkillSessionRequest{
		SessionID:   req.SessionID,
		Enabled:     enabled,
		Active:      active,
		Preparation: prep,
	})
	if err != nil {
		return basesession.SkillSessionResult{}, err
	}
	outActive, _ := jsonutil.TranslateJSON[[]basesession.ArtifactReference](res.Active)
	return basesession.SkillSessionResult{
		SessionID: res.SessionID,
		Active:    outActive,
	}, nil
}

func (a skillControllerAdapter) CloseSkillSession(ctx context.Context, id string) error {
	return a.inner.CloseSkillSession(ctx, id)
}

type appExecutorAdapter struct {
	inner AppExecutor
}

func (a appExecutorAdapter) PrepareAppTool(
	ctx context.Context,
	request basesession.AppToolPreparationRequest,
) (basesession.AppToolPreparation, error) {
	prep, err := a.inner.PrepareAppTool(ctx, AppToolPreparationRequest{
		SessionID: SessionID(request.SessionID),
		RunID:     RunID(request.TurnID),
		App:       v2AppInstanceFromBase(request.App),
		ToolName:  request.ToolName,
		Arguments: jsonutil.RawMessageFromCanonical(request.Arguments),
	})
	if err != nil {
		return basesession.AppToolPreparation{}, err
	}
	proposal, err := jsonutil.TranslateJSON[basesession.ToolCallProposal](prep.Proposal)
	if err != nil {
		return basesession.AppToolPreparation{}, err
	}
	return basesession.AppToolPreparation{Proposal: proposal}, nil
}

func (a appExecutorAdapter) ReadAppResource(
	ctx context.Context,
	request basesession.AppResourceReadRequest,
) (basesession.AppResourceReadResult, error) {
	res, err := a.inner.ReadAppResource(ctx, AppResourceReadRequest{
		SessionID:   SessionID(request.SessionID),
		RunID:       RunID(request.TurnID),
		App:         v2AppInstanceFromBase(request.App),
		ViewID:      AppViewID(request.ViewID),
		ResourceURI: request.ResourceURI,
	})
	if err != nil {
		return basesession.AppResourceReadResult{}, err
	}
	content, err := jsonutil.CanonicalValueFrom(res.Content)
	if err != nil {
		return basesession.AppResourceReadResult{}, err
	}
	return basesession.AppResourceReadResult{Content: content}, nil
}

func (a appExecutorAdapter) ValidateAppContext(
	ctx context.Context,
	request basesession.AppContextStagingRequest,
) (basesession.AppContextUpdate, error) {
	validated, err := a.inner.ValidateAppContext(ctx, AppContextStagingRequest{
		SessionID: SessionID(request.SessionID),
		RunID:     RunID(request.TurnID),
		App:       v2AppInstanceFromBase(request.App),
		ViewID:    AppViewID(request.ViewID),
		Update:    v2AppContextUpdateFromBase(request.Update),
	})
	if err != nil {
		return basesession.AppContextUpdate{}, err
	}
	return baseAppContextUpdateFromV2(validated)
}

type attachmentPreparerAdapter struct {
	inner AttachmentPreparer
}

func (a attachmentPreparerAdapter) PrepareAttachments(
	ctx context.Context,
	owner attachmentRuntime.AttachmentStorageOwner,
	refs []attachmentRuntime.AttachmentReference,
) (handles []attachmentRuntime.AttachmentHandle, prepared []attachmentRuntime.AttachmentReference, err error) {
	prepared, err = a.inner.PrepareAttachments(ctx, owner, refs)
	if err != nil {
		return nil, nil, err
	}
	handles = make([]attachmentRuntime.AttachmentHandle, 0, len(prepared))
	for _, ref := range prepared {
		if ref.Handle == nil {
			return nil, nil, errors.New("attachment preparer returned a reference without a snapshot handle")
		}
		handle := *ref.Handle
		if ref.Mode != "" {
			handle.Mode = attachmentRuntime.AttachmentContentBlockMode(ref.Mode)
		}
		if ref.Label != "" {
			handle.Label = ref.Label
		}
		handles = append(handles, handle)
	}
	return handles, prepared, nil
}

type eventPublisherAdapter struct {
	inner EventPublisher
}

func (a eventPublisherAdapter) PublishRuntimeEvent(
	ctx context.Context,
	e basesession.RuntimeEvent,
) error {
	return a.inner.PublishRuntimeEvent(ctx, v2RuntimeEventFromBase(e))
}

type diagnosticSinkAdapter struct {
	inner DiagnosticSink
}

func (a diagnosticSinkAdapter) ReportRuntimeDiagnostic(
	ctx context.Context,
	d basesession.RuntimeDiagnostic,
) {
	a.inner.ReportRuntimeDiagnostic(ctx, RuntimeDiagnostic{
		SessionID: SessionID(d.SessionID),
		RunID:     RunID(d.TurnID),
		Operation: d.Operation,
		Message:   d.Message,
		Cause:     d.Cause,
		At:        d.At,
	})
}

type checkpointSinkAdapter struct {
	inner CheckpointSink
}

func (a checkpointSinkAdapter) HandleCheckpoint(
	ctx context.Context,
	view basesession.CheckpointView,
) error {
	v2Sess, err := v2SessionFromBase(view.Session)
	if err != nil {
		return err
	}
	var v2Run *Run
	if view.Turn != nil {
		converted, runErr := v2RunFromBaseTurn(*view.Turn)
		if runErr != nil {
			return runErr
		}
		v2Run = &converted
	}
	v2Reason := v2RuntimeEventFromBase(basesession.RuntimeEvent{Kind: view.Reason}).Kind
	return a.inner.HandleCheckpoint(ctx, RuntimeCheckpointView{
		Reason:    v2Reason,
		Session:   v2Sess,
		Run:       v2Run,
		CreatedAt: view.CreatedAt,
	})
}

func (a checkpointSinkAdapter) HandleSessionDeleted(
	ctx context.Context,
	sessionID basesession.SessionID,
) error {
	if sink, ok := a.inner.(SessionDeletionSink); ok {
		return sink.HandleSessionDeleted(ctx, SessionID(sessionID))
	}
	return nil
}
