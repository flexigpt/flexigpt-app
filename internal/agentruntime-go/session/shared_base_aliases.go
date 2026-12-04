package session

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// These aliases retain the temporary V2 Go import path while making
// BaseSession the only owner of the shared domain contracts.
//
// V2-only wire envelopes remain concrete transport structs in this package.
type (
	ArtifactSelection                          = basesession.ArtifactSelection
	ModelReasoningOverride                     = basesession.ModelReasoningOverride
	ModelCacheControlOverride                  = basesession.ModelCacheControlOverride
	ModelOutputJSONSchemaOverride              = basesession.ModelOutputJSONSchemaOverride
	ModelOutputFormatOverride                  = basesession.ModelOutputFormatOverride
	ModelOutputOverride                        = basesession.ModelOutputOverride
	ModelDefaultsOverride                      = basesession.ModelDefaultsOverride
	InstructionSelection                       = basesession.InstructionSelection
	InstructionOverride                        = basesession.InstructionOverride
	ArtifactOverride                           = basesession.ArtifactOverride
	ActiveSkillOverride                        = basesession.ActiveSkillOverride
	WorkspaceSelectionIntent                   = basesession.WorkspaceSelectionIntent
	MCPToolExposure                            = basesession.MCPToolExposure
	MCPToolSelection                           = basesession.MCPToolSelection
	MCPResourceSelection                       = basesession.MCPResourceSelection
	MCPResourceTemplateSelection               = basesession.MCPResourceTemplateSelection
	MCPPromptSelection                         = basesession.MCPPromptSelection
	MCPServerSelection                         = basesession.MCPServerSelection
	MCPServerOverride                          = basesession.MCPServerOverride
	AppContextUpdate                           = basesession.AppContextUpdate
	ResolutionDiagnostic                       = basesession.ResolutionDiagnostic
	ResolvedArtifact                           = basesession.ResolvedArtifact
	ResolutionItem                             = basesession.ResolutionItem
	OperationResolutionSummary                 = basesession.OperationResolutionSummary
	PreparationState                           = basesession.PreparationState
	OperationPreparation                       = basesession.OperationPreparation
	OperationPreparationFailureError           = basesession.OperationPreparationFailureError
	OperationPreparationFailureDetails         = basesession.OperationPreparationFailureDetails
	WorkspaceContextOutcome                    = basesession.WorkspaceContextOutcome
	MCPSelectionAvailability                   = basesession.MCPSelectionAvailability
	SkillResolutionState                       = basesession.SkillResolutionState
	WorkspaceContextResolution                 = basesession.WorkspaceContextResolution
	MCPResolutionDetails                       = basesession.MCPResolutionDetails
	MCPToolResolution                          = basesession.MCPToolResolution
	MCPResourceResolution                      = basesession.MCPResourceResolution
	MCPResourceTemplateResolution              = basesession.MCPResourceTemplateResolution
	MCPPromptResolution                        = basesession.MCPPromptResolution
	AppRoute                                   = basesession.AppRoute
	AppInstance                                = basesession.AppInstance
	ToolBinding                                = basesession.ToolBinding
	ToolResult                                 = basesession.ToolResult
	ToolCall                                   = basesession.ToolCall
	ToolCallProposal                           = basesession.ToolCallProposal
	WaitingRequest                             = basesession.Wait
	AutomationHold                             = basesession.AutomationHold
	AutomationControls                         = basesession.AutomationControls
	ModelExecutionResult                       = basesession.ModelExecutionResult
	UserMessageSkillTemplatePreparationRequest = basesession.UserMessageSkillTemplatePreparationRequest
	UserMessageSkillTemplateResult             = basesession.UserMessageSkillTemplateResult
	InstructionSkillPreviewRequest             = basesession.InstructionSkillPreviewRequest
	InstructionSkillPreviewResult              = basesession.InstructionSkillPreviewResult
	ToolWaitSpec                               = basesession.ToolWaitSpec
	ToolEvaluation                             = basesession.ToolEvaluation
	ToolExecutionRequest                       = basesession.ToolExecutionRequest
	ToolExecutionResult                        = basesession.ToolExecutionResult
	ToolWaitResolutionRequest                  = basesession.ToolWaitResolutionRequest
	ToolWaitResolution                         = basesession.ToolWaitResolution
	ToolExecutor                               = basesession.ToolExecutor
	SkillSessionRequest                        = basesession.SkillSessionRequest
	SkillSessionResult                         = basesession.SkillSessionResult
	SkillSessionController                     = basesession.SkillSessionController
	AppToolPreparationRequest                  = basesession.AppToolPreparationRequest
	AppToolPreparation                         = basesession.AppToolPreparation
	AppResourceReadRequest                     = basesession.AppResourceReadRequest
	AppResourceReadResult                      = basesession.AppResourceReadResult
	AppContextStagingRequest                   = basesession.AppContextStagingRequest
	AppExecutor                                = basesession.AppExecutor
	RuntimeDiagnostic                          = basesession.RuntimeDiagnostic
	DiagnosticSink                             = basesession.DiagnosticSink
)

const (
	MCPToolExposureNone     = basesession.MCPToolExposureNone
	MCPToolExposureAll      = basesession.MCPToolExposureAll
	MCPToolExposureSelected = basesession.MCPToolExposureSelected

	PreparationStatePending  = basesession.PreparationStatePending
	PreparationStatePrepared = basesession.PreparationStatePrepared
	PreparationStateFailed   = basesession.PreparationStateFailed
)
