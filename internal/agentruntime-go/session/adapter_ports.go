package session

import (
	"context"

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
		SessionID:            request.SessionID,
		Configuration:        cfg,
		Input:                v2UserInputFromBase(request.Input),
		OperationID:          request.OperationID,
		PersistConfiguration: request.PersistConfiguration,
	})
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}

	baseDefaults, err := baseConfigurationFromV2(
		prepared.Configuration,
	)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	baseInput, err := baseUserInputFromV2(prepared.Input)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	baseInput.Attachments = jsonutil.CloneJSONInValue(request.Input.Attachments)
	return basesession.PreparedSubmission{
		Defaults:             baseDefaults,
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
		SessionID:            request.SessionID,
		TurnID:               request.TurnID,
		OperationID:          request.OperationID,
		Configuration:        cfg,
		History:              v2TranscriptMessagesFromBase(request.History),
		Current:              v2TranscriptMessageFromBase(request.Current),
		ContinuationRevision: request.ContinuationRevision,
	})
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	return prepared, nil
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

	result, err := a.inner.ExecuteModel(
		ctx,
		ModelExecutionRequest{
			SessionID:      req.SessionID,
			TurnID:         req.TurnID,
			OperationID:    req.OperationID,
			Configuration:  cfg,
			History:        v2TranscriptMessagesFromBase(req.History),
			Current:        v2TranscriptMessageFromBase(req.Current),
			SkillSessionID: req.SkillSessionID,
			Preparation:    req.Preparation,
		},
		stream,
	)
	return result, err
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
		return sink.HandleSessionDeleted(ctx, sessionID)
	}
	return nil
}
