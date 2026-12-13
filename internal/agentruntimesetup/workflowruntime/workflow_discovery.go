package workflowruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"maps"
	"sort"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	workflowDisplayName       = "Workflow"
	effectiveModelDisplayName = "Effective Model"
	workflowPreparationSource = "Workflow preparation"
)

type WorkflowOptionAvailability string

const (
	WorkflowOptionAvailabilityAvailable   WorkflowOptionAvailability = "available"
	WorkflowOptionAvailabilityUnavailable WorkflowOptionAvailability = "unavailable"
)

type WorkflowCatalogOption struct {
	Workflow           basesession.ArtifactSelection `json:"workflow"`
	DisplayName        string                        `json:"displayName"`
	Description        string                        `json:"description,omitempty"`
	Availability       WorkflowOptionAvailability    `json:"availability"`
	AvailabilityReason string                        `json:"availabilityReason,omitempty"`
	IsDefault          bool                          `json:"isDefault,omitempty"`
}

type WorkflowParticipantKind string

const (
	WorkflowParticipantKindAgent    WorkflowParticipantKind = "agent"
	WorkflowParticipantKindModel    WorkflowParticipantKind = "model"
	WorkflowParticipantKindTool     WorkflowParticipantKind = "tool"
	WorkflowParticipantKindWorkflow WorkflowParticipantKind = "workflow"
	WorkflowParticipantKindStep     WorkflowParticipantKind = "step"
)

type WorkflowEntryParticipant struct {
	Key         string                  `json:"key"`
	DisplayName string                  `json:"displayName"`
	Description string                  `json:"description,omitempty"`
	Kind        WorkflowParticipantKind `json:"kind"`
	Replaceable bool                    `json:"replaceable"`
}

type WorkflowBindingTargetFamily string

const (
	WorkflowBindingTargetFamilyAgent    WorkflowBindingTargetFamily = "agent"
	WorkflowBindingTargetFamilyModel    WorkflowBindingTargetFamily = "model"
	WorkflowBindingTargetFamilyTool     WorkflowBindingTargetFamily = "tool"
	WorkflowBindingTargetFamilyWorkflow WorkflowBindingTargetFamily = "workflow"
	WorkflowBindingTargetFamilyMCPTool  WorkflowBindingTargetFamily = "mcpTool"
)

type WorkflowBindingOption struct {
	Selection          basesession.ArtifactSelection `json:"selection"`
	DisplayName        string                        `json:"displayName"`
	Availability       WorkflowOptionAvailability    `json:"availability"`
	AvailabilityReason string                        `json:"availabilityReason,omitempty"`
	Source             string                        `json:"source"`
}

type WorkflowBindingDescriptor struct {
	Key              string                      `json:"key"`
	DisplayName      string                      `json:"displayName"`
	Description      string                      `json:"description,omitempty"`
	TargetFamily     WorkflowBindingTargetFamily `json:"targetFamily"`
	AllowReplacement bool                        `json:"allowReplacement"`
	MCPToolName      string                      `json:"mcpToolName,omitempty"`
	Default          *WorkflowBindingOption      `json:"default,omitempty"`
	Effective        *WorkflowBindingOption      `json:"effective,omitempty"`
	Options          []WorkflowBindingOption     `json:"options"`
}

// WorkflowDestinationValueSource identifies the layer that currently supplies
// a destination value. A missing destination preference means that Workflow
// source remains the effective fallback.
type WorkflowDestinationValueSource string

const (
	WorkflowDestinationValueSourceWorkflow   WorkflowDestinationValueSource = "workflow"
	WorkflowDestinationValueSourcePreference WorkflowDestinationValueSource = "preference"
)

// WorkflowDestinationTargetChoice is a compatible Artifact-backed target
// selection for one call destination. Frontends must use Selection for a
// later set request and must not render its Artifact identifiers as labels.
type WorkflowDestinationTargetChoice struct {
	Selection          basesession.ArtifactSelection `json:"selection"`
	DisplayName        string                        `json:"displayName"`
	TargetKind         WorkflowParticipantKind       `json:"targetKind"`
	Availability       WorkflowOptionAvailability    `json:"availability"`
	AvailabilityReason string                        `json:"availabilityReason,omitempty"`
	Source             string                        `json:"source"`
}

// WorkflowEntryDestinationValue exposes the current effective destination
// value. Configuration and Direct are destination-scoped sparse overrides.
// Their absence means that the destination inherits the shared invocation
// configuration or Workflow source value.
type WorkflowEntryDestinationValue struct {
	Source        WorkflowDestinationValueSource                          `json:"source"`
	Target        *WorkflowDestinationTargetChoice                        `json:"target,omitempty"`
	Configuration *basesession.InvocationDefaultsOverride                 `json:"configuration,omitempty"`
	Direct        *workflowsessionRuntime.WorkflowDirectOperationSettings `json:"direct,omitempty"`
}

// WorkflowEntryDestinationCapabilities identifies supported set and clear
// operations for exactly one destination. Clear removes only the
// destination-scoped consumer preference. It never means an omitted request
// field.
type WorkflowEntryDestinationCapabilities struct {
	SetTarget         bool `json:"setTarget"`
	SetConfiguration  bool `json:"setConfiguration"`
	SetDirectSettings bool `json:"setDirectSettings"`
	Clear             bool `json:"clear"`
}

type WorkflowEntryDestination struct {
	Destination   workflowsessionRuntime.WorkflowDestinationRef `json:"destination"`
	DisplayName   string                                        `json:"displayName"`
	TargetKinds   []WorkflowParticipantKind                     `json:"targetKinds"`
	Effective     WorkflowEntryDestinationValue                 `json:"effective"`
	TargetChoices []WorkflowDestinationTargetChoice             `json:"targetChoices"`
	Capabilities  WorkflowEntryDestinationCapabilities          `json:"capabilities"`
}

type WorkflowEntryInput struct {
	Available              bool                    `json:"available"`
	UnavailableReason      string                  `json:"unavailableReason,omitempty"`
	Schema                 jsonutil.CanonicalValue `json:"schema,omitempty"`
	DefaultValue           jsonutil.CanonicalValue `json:"defaultValue,omitempty"`
	Required               bool                    `json:"required"`
	PrimaryTextDestination string                  `json:"primaryTextDestination,omitempty"`
	SupportsJSON           bool                    `json:"supportsJSON"`
}

type WorkflowAttachmentDestinationKind string

const (
	WorkflowAttachmentDestinationSharedMessage WorkflowAttachmentDestinationKind = "sharedMessage"
	WorkflowAttachmentDestinationWorkflowData  WorkflowAttachmentDestinationKind = "workflowData"
)

type WorkflowEntryAttachmentDestination struct {
	Key         string                                               `json:"key"`
	DisplayName string                                               `json:"displayName"`
	Description string                                               `json:"description,omitempty"`
	Kind        WorkflowAttachmentDestinationKind                    `json:"kind"`
	Default     bool                                                 `json:"default,omitempty"`
	Cardinality workflowsessionRuntime.WorkflowAttachmentCardinality `json:"cardinality"`
	Modes       []string                                             `json:"modes,omitempty"`
	Interaction workflowsessionRuntime.WorkflowAttachmentInteraction `json:"interaction,omitempty"`
}

// WorkflowEntryPresentationMode is a presentation-only entry fact. It does
// not change Workflow scheduling or admission behavior.
type WorkflowEntryPresentationMode string

const (
	WorkflowEntryPresentationModeOrdinaryMessage WorkflowEntryPresentationMode = "ordinaryMessage"
	WorkflowEntryPresentationModeProcessLaunch   WorkflowEntryPresentationMode = "processLaunch"
)

// WorkflowEntryPresentation lets the frontend distinguish normal repeated
// messaging from a deliberate process launch without inspecting Artifact
// names, Workflow topology, or frontend source metadata.
type WorkflowEntryPresentation struct {
	Mode            WorkflowEntryPresentationMode `json:"mode"`
	MessageWorkflow WorkflowCatalogOption         `json:"messageWorkflow"`
}

type WorkflowEntryTriggerEvent struct {
	Event    string                                         `json:"event"`
	Behavior workflowsessionRuntime.WorkflowTriggerBehavior `json:"behavior"`
}

type WorkflowEntryTriggerSchedule struct {
	Calendar string                                        `json:"calendar,omitempty"`
	Interval workflowsessionRuntime.WorkflowDuration       `json:"interval,omitempty"`
	TimeZone string                                        `json:"timeZone,omitempty"`
	Overlap  workflowsessionRuntime.WorkflowTriggerOverlap `json:"overlap"`
	Missed   workflowsessionRuntime.WorkflowTriggerMissed  `json:"missed"`
}

type WorkflowEntryTrigger struct {
	Name        string                                     `json:"name"`
	DisplayName string                                     `json:"displayName"`
	Description string                                     `json:"description,omitempty"`
	Kind        workflowsessionRuntime.WorkflowTriggerKind `json:"kind"`
	Event       *WorkflowEntryTriggerEvent                 `json:"event,omitempty"`
	Schedule    *WorkflowEntryTriggerSchedule              `json:"schedule,omitempty"`
}

type WorkflowEntryDescription struct {
	Workflow               WorkflowCatalogOption                `json:"workflow"`
	Presentation           WorkflowEntryPresentation            `json:"presentation"`
	Input                  *WorkflowEntryInput                  `json:"input,omitempty"`
	Participants           []WorkflowEntryParticipant           `json:"participants"`
	Destinations           []WorkflowEntryDestination           `json:"destinations"`
	Bindings               []WorkflowBindingDescriptor          `json:"bindings"`
	AttachmentDestinations []WorkflowEntryAttachmentDestination `json:"attachmentDestinations"`
	Triggers               []WorkflowEntryTrigger               `json:"triggers"`
}

type WorkflowPreparationSeverity string

const (
	WorkflowPreparationSeverityInfo    WorkflowPreparationSeverity = "info"
	WorkflowPreparationSeverityWarning WorkflowPreparationSeverity = "warning"
	WorkflowPreparationSeverityError   WorkflowPreparationSeverity = "error"
)

type WorkflowPreparationDiagnostic struct {
	Code     string                      `json:"code"`
	Message  string                      `json:"message"`
	Severity WorkflowPreparationSeverity `json:"severity"`
	Subject  *WorkflowPreparationSubject `json:"subject,omitempty"`
}

type WorkflowPreparationSubject struct {
	BindingKey         string                                         `json:"bindingKey,omitempty"`
	Destination        *workflowsessionRuntime.WorkflowDestinationRef `json:"destination,omitempty"`
	InputPath          string                                         `json:"inputPath,omitempty"`
	ConfigurationField string                                         `json:"configurationField,omitempty"`
}

type WorkflowPreparationParticipant struct {
	Key              string                  `json:"key"`
	DisplayName      string                  `json:"displayName"`
	Kind             WorkflowParticipantKind `json:"kind"`
	ModelDisplayName string                  `json:"modelDisplayName,omitempty"`
	ModelSource      string                  `json:"modelSource,omitempty"`
}

type WorkflowPreparationContributionState string

const (
	WorkflowPreparationContributionIncluded    WorkflowPreparationContributionState = "included"
	WorkflowPreparationContributionExcluded    WorkflowPreparationContributionState = "excluded"
	WorkflowPreparationContributionUnavailable WorkflowPreparationContributionState = "unavailable"
)

type WorkflowPreparationContribution struct {
	Kind        string                               `json:"kind"`
	Owner       basesession.ConfigurationOwner       `json:"owner"`
	State       WorkflowPreparationContributionState `json:"state"`
	Selection   *basesession.ArtifactSelection       `json:"selection,omitempty"`
	DisplayName string                               `json:"displayName"`
	Reason      string                               `json:"reason,omitempty"`
}

type WorkflowPreparationContextEligibility struct {
	Name      string `json:"name"`
	Available bool   `json:"available"`
	Reason    string `json:"reason,omitempty"`
}

type WorkflowPreparationCapabilities struct {
	ModelRequired                   bool     `json:"modelRequired"`
	SupportsInvocationConfiguration bool     `json:"supportsInvocationConfiguration"`
	SupportsDirectOperationSettings bool     `json:"supportsDirectOperationSettings"`
	SupportsTurnLimits              bool     `json:"supportsTurnLimits"`
	ContextForms                    []string `json:"contextForms,omitempty"`
}

type WorkflowPreparationAttachmentState string

const (
	WorkflowPreparationAttachmentAvailable       WorkflowPreparationAttachmentState = "available"
	WorkflowPreparationAttachmentAccepted        WorkflowPreparationAttachmentState = "accepted"
	WorkflowPreparationAttachmentRequiresCapture WorkflowPreparationAttachmentState = "requiresCapture"
	WorkflowPreparationAttachmentDeferred        WorkflowPreparationAttachmentState = "deferred"
	WorkflowPreparationAttachmentInvalid         WorkflowPreparationAttachmentState = "invalid"
)

type WorkflowPreparationAttachmentEligibility struct {
	Destination          string                                               `json:"destination"`
	DisplayName          string                                               `json:"displayName"`
	Cardinality          workflowsessionRuntime.WorkflowAttachmentCardinality `json:"cardinality"`
	Modes                []string                                             `json:"modes,omitempty"`
	Interaction          workflowsessionRuntime.WorkflowAttachmentInteraction `json:"interaction,omitempty"`
	State                WorkflowPreparationAttachmentState                   `json:"state"`
	AttachmentCount      int                                                  `json:"attachmentCount"`
	SourceReferenceCount int                                                  `json:"sourceReferenceCount"`
	Reason               string                                               `json:"reason,omitempty"`
}

type WorkflowPreparationDestination struct {
	Destination         workflowsessionRuntime.WorkflowDestinationRef `json:"destination"`
	DisplayName         string                                        `json:"displayName"`
	TargetKind          WorkflowParticipantKind                       `json:"targetKind"`
	TargetDisplayName   string                                        `json:"targetDisplayName"`
	ModelDisplayName    string                                        `json:"modelDisplayName,omitempty"`
	ModelSource         string                                        `json:"modelSource,omitempty"`
	ConfigurationSource string                                        `json:"configurationSource,omitempty"`
	Contributions       []WorkflowPreparationContribution             `json:"contributions"`
	ContextEligibility  []WorkflowPreparationContextEligibility       `json:"contextEligibility"`
	Capabilities        WorkflowPreparationCapabilities               `json:"capabilities"`
}

type WorkflowPreparationSummary struct {
	Entry               WorkflowEntryDescription                   `json:"entry"`
	Ready               bool                                       `json:"ready"`
	EffectiveModelCount int                                        `json:"effectiveModelCount"`
	AdditionalInput     *WorkflowAdditionalInputPreparation        `json:"additionalInput,omitempty"`
	Participants        []WorkflowPreparationParticipant           `json:"participants"`
	Destinations        []WorkflowPreparationDestination           `json:"destinations"`
	Attachments         []WorkflowPreparationAttachmentEligibility `json:"attachments"`
	Diagnostics         []WorkflowPreparationDiagnostic            `json:"diagnostics,omitempty"`
}

type WorkflowBindingOptionRequest struct {
	SessionID  basesession.SessionID           `json:"sessionID,omitempty"`
	Selection  *WorkflowSelectionRequest       `json:"selection,omitempty"`
	BindingKey string                          `json:"bindingKey"`
	Candidates []basesession.ArtifactSelection `json:"candidates,omitempty"`
}

type WorkflowDestinationOptionRequest struct {
	SessionID   basesession.SessionID                         `json:"sessionID,omitempty"`
	Selection   *WorkflowSelectionRequest                     `json:"selection,omitempty"`
	Destination workflowsessionRuntime.WorkflowDestinationRef `json:"destination"`
	Candidates  []basesession.ArtifactSelection               `json:"candidates,omitempty"`
}

type WorkflowEntryDescriptionRequest struct {
	SessionID basesession.SessionID     `json:"sessionID,omitempty"`
	Selection *WorkflowSelectionRequest `json:"selection,omitempty"`
}

type WorkflowPreparationRequest struct {
	SessionID            basesession.SessionID                                `json:"sessionID,omitempty"`
	Input                SubmitInput                                          `json:"input"`
	Configuration        *basesession.SessionConfiguration                    `json:"configuration,omitempty"`
	Workflow             *WorkflowSelectionRequest                            `json:"workflowSelection,omitempty"`
	Bindings             map[string]basesession.ArtifactSelection             `json:"bindings,omitempty"`
	Limits               *SubmitLimits                                        `json:"limits,omitempty"`
	DestinationOverrides []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationOverrides,omitempty"`
}

// WorkflowCatalog is setup-owned. It is intentionally narrow so application
// composition can later provide installed Artifact discovery without making
// Session Runtime depend on an Artifact Store or a Store wrapper.
type WorkflowCatalog interface {
	ListWorkflowOptions(
		ctx context.Context,
	) ([]WorkflowCatalogOption, error)
}

type StaticWorkflowCatalog struct {
	options []WorkflowCatalogOption
}

func NewStaticWorkflowCatalog(
	defaultWorkflow basesession.ArtifactSelection,
) *StaticWorkflowCatalog {
	if defaultWorkflow.RootID == "" || defaultWorkflow.ArtifactID == "" {
		return &StaticWorkflowCatalog{}
	}

	return &StaticWorkflowCatalog{
		options: []WorkflowCatalogOption{{
			Workflow:     defaultWorkflow,
			DisplayName:  "Base Workflow",
			Description:  "A standard conversation response.",
			Availability: WorkflowOptionAvailabilityAvailable,
			IsDefault:    true,
		}},
	}
}

func (c *StaticWorkflowCatalog) ListWorkflowOptions(
	_ context.Context,
) ([]WorkflowCatalogOption, error) {
	if c == nil {
		return nil, nil
	}
	return jsonutil.CloneJSONInValue(c.options), nil
}

func (s *SessionService) ListWorkflowOptions(
	ctx context.Context,
) ([]WorkflowCatalogOption, error) {
	if s == nil {
		return nil, errors.New("workflow session service is unavailable")
	}

	catalog := s.config.Catalog
	if catalog == nil {
		catalog = NewStaticWorkflowCatalog(s.config.DefaultWorkflow)
	}

	options, err := catalog.ListWorkflowOptions(ctx)
	if err != nil {
		return nil, err
	}

	seen := make(map[string]struct{}, len(options))
	for index := range options {
		option := &options[index]
		if err := basesession.ValidateArtifactSelection(option.Workflow); err != nil {
			return nil, err
		}
		if strings.TrimSpace(option.DisplayName) == "" {
			option.DisplayName = workflowDisplayName
		}
		switch option.Availability {
		case "":
			option.Availability = WorkflowOptionAvailabilityAvailable
		case WorkflowOptionAvailabilityAvailable,
			WorkflowOptionAvailabilityUnavailable:
		default:
			return nil, errors.New("workflow catalog option availability is invalid")
		}

		key := option.Workflow.CanonicalKey()
		if _, duplicate := seen[key]; duplicate {
			return nil, errors.New("workflow catalog contains a duplicate selection")
		}
		seen[key] = struct{}{}
	}

	sort.Slice(options, func(left, right int) bool {
		if options[left].IsDefault != options[right].IsDefault {
			return options[left].IsDefault
		}
		return strings.ToLower(options[left].DisplayName) < strings.ToLower(options[right].DisplayName)
	})
	return options, nil
}

func (s *SessionService) GetWorkflowEntryDescription(
	ctx context.Context,
	request WorkflowEntryDescriptionRequest,
) (WorkflowEntryDescription, error) {
	if s == nil {
		return WorkflowEntryDescription{}, errors.New(
			"workflow session service is unavailable",
		)
	}

	selection, err := s.workflowSelectionForRequest(
		ctx,
		request.SessionID,
		request.Selection,
	)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}

	option, err := s.workflowCatalogOptionFor(ctx, selection.Workflow)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}
	presentation, err := s.workflowEntryPresentation(
		ctx,
		selection.Workflow,
	)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}
	if option.Availability == WorkflowOptionAvailabilityUnavailable {
		description := unavailableWorkflowEntryDescription(option)
		description.Presentation = presentation
		return description, nil
	}

	effectiveConfiguration := basesession.SessionConfiguration{}
	if request.SessionID != "" {
		baseSession, readErr := s.base.GetSession(ctx, request.SessionID)
		if readErr != nil {
			return WorkflowEntryDescription{}, readErr
		}
		effectiveConfiguration = baseSession.Defaults
	}
	preferenceOverrides := []workflowsessionRuntime.WorkflowDestinationOverride{}
	if request.SessionID != "" {
		preferences, _, preferenceErr := s.workflow.GetWorkflowDestinationPreferences(
			ctx,
			request.SessionID,
			selection.Workflow,
		)
		if preferenceErr != nil {
			return WorkflowEntryDescription{}, preferenceErr
		}
		preferenceOverrides = preferences.Overrides
	}
	bindings := s.effectiveWorkflowBindings(
		selection.Bindings,
		effectiveConfiguration,
		nil,
	)
	bindings, err = applyWorkflowBindingDestinationOverrides(
		bindings,
		preferenceOverrides,
	)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}
	defaults := basesession.InvocationDefaultsFromConfiguration(
		effectiveConfiguration,
	)
	programSnapshot, err := s.admission.PrepareWorkflowTemplate(
		ctx,
		selection.Workflow,
		bindings,
		&defaults,
	)
	if err != nil {
		option.Availability = WorkflowOptionAvailabilityUnavailable
		option.AvailabilityReason = err.Error()
		return unavailableWorkflowEntryDescription(option), nil
	}

	program, err := jsonutil.DecodeCanonicalValue[workflowsessionRuntime.WorkflowProgram](programSnapshot.Payload)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}

	binds, err := s.admission.DescribeWorkflowBindings(
		ctx,
		selection.Workflow,
		bindings,
	)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}
	destinations, err := workflowEntryDestinationsFromProgram(
		program,
		preferenceOverrides,
	)
	if err != nil {
		return WorkflowEntryDescription{}, err
	}
	description := workflowEntryDescriptionFromProgram(option, program, binds, destinations)
	description.Presentation = presentation
	return description, nil
}

func (s *SessionService) ListWorkflowBindingOptions(
	ctx context.Context,
	request WorkflowBindingOptionRequest,
) ([]WorkflowBindingOption, error) {
	selection, err := s.workflowSelectionForRequest(
		ctx,
		request.SessionID,
		request.Selection,
	)
	if err != nil {
		return nil, err
	}
	return s.admission.ListWorkflowBindingOptions(
		ctx,
		selection.Workflow,
		selection.Bindings,
		request.BindingKey,
		request.Candidates,
	)
}

func (s *SessionService) ListWorkflowDestinationOptions(
	ctx context.Context,
	request WorkflowDestinationOptionRequest,
) ([]WorkflowDestinationTargetChoice, error) {
	if err := request.Destination.Validate(); err != nil {
		return nil, err
	}
	if request.Destination.Kind != workflowsessionRuntime.WorkflowDestinationKindCall {
		return nil, errors.New(
			"workflow destination option lookup requires a call destination",
		)
	}

	selection, err := s.workflowSelectionForRequest(
		ctx,
		request.SessionID,
		request.Selection,
	)
	if err != nil {
		return nil, err
	}
	return s.admission.ListWorkflowDestinationOptions(
		ctx, selection.Workflow, request.Destination.CallPath, request.Candidates,
	)
}

func (s *SessionService) PrepareWorkflowSubmission(
	ctx context.Context,
	request WorkflowPreparationRequest,
) (WorkflowPreparationSummary, error) {
	if s == nil {
		return WorkflowPreparationSummary{}, errors.New(
			"workflow session service is unavailable",
		)
	}
	if err := request.Limits.Validate(); err != nil {
		return WorkflowPreparationSummary{}, err
	}
	for _, override := range request.DestinationOverrides {
		if err := override.Validate(); err != nil {
			return WorkflowPreparationSummary{}, err
		}
	}

	selection, err := s.workflowSelectionForRequest(
		ctx,
		request.SessionID,
		request.Workflow,
	)
	if err != nil {
		return WorkflowPreparationSummary{}, err
	}

	entry, err := s.GetWorkflowEntryDescription(
		ctx,
		WorkflowEntryDescriptionRequest{
			SessionID: request.SessionID,
			Selection: &selection,
		},
	)
	if err != nil {
		return WorkflowPreparationSummary{}, err
	}

	summary := WorkflowPreparationSummary{
		Entry:        entry,
		Participants: []WorkflowPreparationParticipant{},
		Destinations: []WorkflowPreparationDestination{},
		Attachments:  []WorkflowPreparationAttachmentEligibility{},
	}

	effectiveConfiguration := basesession.SessionConfiguration{}
	if request.SessionID != "" {
		baseSession, readErr := s.base.GetSession(ctx, request.SessionID)
		if readErr != nil {
			return WorkflowPreparationSummary{}, readErr
		}
		effectiveConfiguration = baseSession.Defaults
		if request.Configuration != nil {
			prepared, prepareErr := s.base.PrepareInvocationConfiguration(
				ctx,
				request.SessionID,
				*request.Configuration,
			)
			if prepareErr != nil {
				summary.Diagnostics = append(
					summary.Diagnostics,
					WorkflowPreparationDiagnostic{
						Code:     "configuration_invalid",
						Message:  prepareErr.Error(),
						Severity: WorkflowPreparationSeverityError,
						Subject:  &WorkflowPreparationSubject{ConfigurationField: "configuration"},
					},
				)
				return summary, nil
			}
			effectiveConfiguration = prepared
		}
	} else if request.Configuration != nil {
		effectiveConfiguration = *request.Configuration
	}

	input := request.Input.Data
	if len(input) == 0 {
		input = jsonutil.MustCanonicalValue(map[string]any{})
	}
	additionalInput, inputDiagnostics := workflowAdditionalInputPreparation(
		entry.Input,
		input,
	)
	if additionalInput != nil {
		summary.AdditionalInput = additionalInput
		summary.Diagnostics = append(summary.Diagnostics, inputDiagnostics...)
		if !additionalInput.Valid {
			return summary, nil
		}
	}

	attachments, attachmentDiagnostics := workflowPreparationAttachmentEligibility(
		entry.AttachmentDestinations,
		request.Input,
	)
	summary.Attachments = attachments
	summary.Diagnostics = append(
		summary.Diagnostics,
		attachmentDiagnostics...,
	)
	if workflowPreparationHasInvalidAttachment(summary.Attachments) {
		return summary, nil
	}

	attachmentInputs, attachmentErr := workflowAttachmentPreviewInputs(
		request.Input.Attachments,
	)
	if attachmentErr != nil {
		summary.Diagnostics = append(
			summary.Diagnostics,
			WorkflowPreparationDiagnostic{
				Code:     "workflow_attachment_preview_invalid",
				Message:  attachmentErr.Error(),
				Severity: WorkflowPreparationSeverityError,
				Subject:  &WorkflowPreparationSubject{InputPath: "attachments"},
			},
		)
		return summary, nil
	}

	var turnLimits *basesession.TurnLimits
	if request.Limits != nil {
		turnLimits = request.Limits.Turn
	}
	defaults := basesession.InvocationDefaultsFromConfiguration(
		effectiveConfiguration,
	)
	preferences, _, preferenceErr := s.workflow.GetWorkflowDestinationPreferences(
		ctx,
		request.SessionID,
		selection.Workflow,
	)
	if preferenceErr != nil {
		return WorkflowPreparationSummary{}, preferenceErr
	}
	effectiveOverrides := mergeSubmissionDestinationOverrides(
		preferences.Overrides,
		request.DestinationOverrides,
	)
	bindings := s.effectiveWorkflowBindings(
		selection.Bindings,
		effectiveConfiguration,
		request.Bindings,
	)
	bindings, err = applyWorkflowBindingDestinationOverrides(
		bindings,
		effectiveOverrides,
	)
	if err != nil {
		return WorkflowPreparationSummary{}, err
	}

	programSnapshot, prepareErr := s.admission.PrepareWorkflow(
		ctx,
		PreparationRequest{
			Workflow:             selection.Workflow,
			Input:                input,
			Bindings:             bindings,
			InvocationDefaults:   &defaults,
			TurnLimits:           turnLimits,
			DestinationOverrides: effectiveOverrides,
			AttachmentInputs:     attachmentInputs,
		},
	)
	if prepareErr != nil {
		summary.Diagnostics = append(
			summary.Diagnostics,
			WorkflowPreparationDiagnostic{
				Code:     "workflow_preparation_failed",
				Message:  prepareErr.Error(),
				Severity: WorkflowPreparationSeverityError,
				Subject:  &WorkflowPreparationSubject{ConfigurationField: "workflow"},
			},
		)
		return summary, nil
	}

	program, decodeErr := jsonutil.DecodeCanonicalValue[workflowsessionRuntime.WorkflowProgram](programSnapshot.Payload)
	if decodeErr != nil {
		return WorkflowPreparationSummary{}, decodeErr
	}

	bindingDescriptors, descriptorErr := s.admission.DescribeWorkflowBindings(
		ctx,
		selection.Workflow,
		bindings,
	)
	if descriptorErr != nil {
		return WorkflowPreparationSummary{}, descriptorErr
	}
	option, optionErr := s.workflowCatalogOptionFor(
		ctx,
		selection.Workflow,
	)
	if optionErr != nil {
		return WorkflowPreparationSummary{}, optionErr
	}
	option.Availability = WorkflowOptionAvailabilityAvailable
	option.AvailabilityReason = ""
	entryDestinations, destinationErr := workflowEntryDestinationsFromProgram(
		program,
		effectiveOverrides,
	)
	if destinationErr != nil {
		return WorkflowPreparationSummary{}, destinationErr
	}
	summary.Entry = workflowEntryDescriptionFromProgram(
		option,
		program,
		bindingDescriptors,
		entryDestinations,
	)
	summary.Entry.Presentation = entry.Presentation

	if summary.Entry.Presentation.Mode == "" {
		summary.Entry.Presentation = entry.Presentation
	}

	names := make([]string, 0, len(program.Targets))
	for name := range program.Targets {
		names = append(names, name)
	}
	sort.Strings(names)

	for _, name := range names {
		target := program.Targets[name]
		kind := workflowParticipantKindForTarget(target.Kind)
		participant := WorkflowPreparationParticipant{
			Key:         name,
			DisplayName: workflowParticipantDisplayName(name, kind),
			Kind:        kind,
		}
		switch target.Kind {
		case workflowsessionRuntime.WorkflowTargetModel,
			workflowsessionRuntime.WorkflowTargetAgent,
			workflowsessionRuntime.WorkflowTargetProviderTool:
			summary.EffectiveModelCount++
			participant.ModelDisplayName = effectiveModelDisplayName
			participant.ModelSource = workflowPreparationSource
		default:
		}
		summary.Participants = append(summary.Participants, participant)
	}

	destinations, destinationDiagnostics := workflowPreparationDestinations(
		program,
	)
	summary.Destinations = destinations
	summary.Diagnostics = append(
		summary.Diagnostics,
		destinationDiagnostics...,
	)
	summary.Ready = !workflowPreparationHasErrors(summary.Diagnostics)
	return summary, nil
}

func (s *SessionService) workflowSelectionForRequest(
	ctx context.Context,
	sessionID basesession.SessionID,
	explicit *WorkflowSelectionRequest,
) (WorkflowSelectionRequest, error) {
	if explicit != nil {
		return s.requestedSelection(explicit)
	}
	if sessionID == "" {
		return s.requestedSelection(nil)
	}

	current, err := s.workflow.GetWorkflowSelection(ctx, sessionID)
	if err != nil {
		return WorkflowSelectionRequest{}, err
	}
	return WorkflowSelectionRequest{
		Workflow: current.Workflow,
		Bindings: current.Bindings,
	}, nil
}

func (s *SessionService) workflowCatalogOptionFor(
	ctx context.Context,
	selection basesession.ArtifactSelection,
) (WorkflowCatalogOption, error) {
	options, err := s.ListWorkflowOptions(ctx)
	if err != nil {
		return WorkflowCatalogOption{}, err
	}
	for _, option := range options {
		if option.Workflow.RootID == selection.RootID &&
			option.Workflow.ArtifactID == selection.ArtifactID {
			return option, nil
		}
	}

	displayName := workflowDisplayName
	if selection.RootID == s.config.DefaultWorkflow.RootID &&
		selection.ArtifactID == s.config.DefaultWorkflow.ArtifactID {
		displayName = "Base Workflow"
	}
	return WorkflowCatalogOption{
		Workflow:     selection,
		DisplayName:  displayName,
		Availability: WorkflowOptionAvailabilityAvailable,
	}, nil
}

func (s *SessionService) workflowEntryPresentation(
	ctx context.Context,
	selected basesession.ArtifactSelection,
) (WorkflowEntryPresentation, error) {
	ordinary := s.config.OrdinaryMessageWorkflow
	if ordinary.RootID == "" && ordinary.ArtifactID == "" {
		ordinary = s.config.DefaultWorkflow
	}
	if err := basesession.ValidateArtifactSelection(ordinary); err != nil {
		return WorkflowEntryPresentation{}, err
	}

	messageWorkflow := WorkflowCatalogOption{
		Workflow:           ordinary,
		DisplayName:        "Message workflow",
		Availability:       WorkflowOptionAvailabilityUnavailable,
		AvailabilityReason: "The configured ordinary-message Workflow is unavailable.",
	}
	options, err := s.ListWorkflowOptions(ctx)
	if err != nil {
		return WorkflowEntryPresentation{}, err
	}
	for _, option := range options {
		if option.Workflow.RootID != ordinary.RootID ||
			option.Workflow.ArtifactID != ordinary.ArtifactID {
			continue
		}
		messageWorkflow = option
		break
	}

	mode := WorkflowEntryPresentationModeProcessLaunch
	if selected.RootID == ordinary.RootID &&
		selected.ArtifactID == ordinary.ArtifactID {
		mode = WorkflowEntryPresentationModeOrdinaryMessage
	}
	return WorkflowEntryPresentation{
		Mode:            mode,
		MessageWorkflow: messageWorkflow,
	}, nil
}

func (s *SessionService) effectiveWorkflowBindings(
	selected map[string]basesession.ArtifactSelection,
	configuration basesession.SessionConfiguration,
	requested map[string]basesession.ArtifactSelection,
) map[string]basesession.ArtifactSelection {
	hasSelectedAgent := false
	if selected != nil {
		_, hasSelectedAgent = selected[s.config.DefaultAgentBinding]
	}

	if len(requested) == 0 &&
		(configuration.Agent == nil || hasSelectedAgent) {
		return selected
	}

	bindings := make(
		map[string]basesession.ArtifactSelection,
		len(selected)+len(requested)+1,
	)
	maps.Copy(bindings, selected)
	maps.Copy(bindings, requested)
	if configuration.Agent != nil {
		if _, found := bindings[s.config.DefaultAgentBinding]; !found {
			bindings[s.config.DefaultAgentBinding] = *configuration.Agent
		}
	}
	return bindings
}

func workflowEntryDescriptionFromProgram(
	option WorkflowCatalogOption,
	program workflowsessionRuntime.WorkflowProgram,
	bindings []WorkflowBindingDescriptor,
	destinations []WorkflowEntryDestination,
) WorkflowEntryDescription {
	output := WorkflowEntryDescription{
		Workflow:     option,
		Bindings:     bindings,
		Destinations: destinations,
		AttachmentDestinations: []WorkflowEntryAttachmentDestination{{
			Key:         string(WorkflowAttachmentDestinationSharedMessage),
			DisplayName: "Shared message",
			Description: "Attach to the conversation message.",
			Kind:        WorkflowAttachmentDestinationSharedMessage,
			Default:     true,
			Cardinality: workflowsessionRuntime.WorkflowAttachmentCardinalityMany,
			Modes:       []string{"text", "image", "file"},
			Interaction: "conversation",
		}},
		Participants: []WorkflowEntryParticipant{},
		Triggers:     []WorkflowEntryTrigger{},
	}

	for _, destination := range program.Attachments {
		output.AttachmentDestinations = append(
			output.AttachmentDestinations,
			WorkflowEntryAttachmentDestination{
				Key:         destination.Key,
				DisplayName: destination.DisplayName,
				Description: destination.Description,
				Kind:        WorkflowAttachmentDestinationWorkflowData,
				Cardinality: destination.Cardinality,
				Modes:       append([]string(nil), destination.Modes...),
				Interaction: destination.Interaction,
			},
		)
	}

	input := workflowEntryInput(program.InputSchema)
	if input.Available || input.UnavailableReason != "" {
		output.Input = &input
	}

	names := make([]string, 0, len(program.Targets))
	for name := range program.Targets {
		names = append(names, name)
	}
	sort.Strings(names)

	for _, name := range names {
		target := program.Targets[name]
		kind := workflowParticipantKindForTarget(target.Kind)
		output.Participants = append(
			output.Participants,
			WorkflowEntryParticipant{
				Key:         name,
				DisplayName: workflowParticipantDisplayName(name, kind),
				Kind:        kind,
			},
		)
	}

	for _, trigger := range program.Triggers {
		output.Triggers = append(output.Triggers, workflowEntryTriggerFromProgram(trigger))
	}
	return output
}

func unavailableWorkflowEntryDescription(
	option WorkflowCatalogOption,
) WorkflowEntryDescription {
	return WorkflowEntryDescription{
		Workflow:               option,
		Participants:           []WorkflowEntryParticipant{},
		Destinations:           []WorkflowEntryDestination{},
		Bindings:               []WorkflowBindingDescriptor{},
		AttachmentDestinations: []WorkflowEntryAttachmentDestination{},
		Triggers:               []WorkflowEntryTrigger{},
	}
}

func workflowEntryTriggerFromProgram(
	trigger workflowsessionRuntime.WorkflowTrigger,
) WorkflowEntryTrigger {
	output := WorkflowEntryTrigger{
		Name: trigger.Name,
		DisplayName: workflowParticipantDisplayName(
			trigger.Name,
			WorkflowParticipantKindStep,
		),
		Kind: trigger.Kind(),
	}
	if trigger.Event != nil {
		behavior := trigger.Event.Behavior
		if behavior == "" {
			behavior = workflowsessionRuntime.WorkflowTriggerBehaviorStart
		}
		output.Event = &WorkflowEntryTriggerEvent{
			Event:    trigger.Event.Event,
			Behavior: behavior,
		}
	}
	if trigger.Schedule != nil {
		overlap := trigger.Schedule.Overlap
		if overlap == "" {
			overlap = workflowsessionRuntime.WorkflowTriggerOverlapAllow
		}
		missed := trigger.Schedule.Missed
		if missed.Mode == "" {
			missed.Mode = workflowsessionRuntime.WorkflowTriggerMissedSkip
		}
		output.Schedule = &WorkflowEntryTriggerSchedule{
			Calendar: trigger.Schedule.Calendar,
			Interval: trigger.Schedule.Interval,
			TimeZone: trigger.Schedule.TimeZone,
			Overlap:  overlap,
			Missed:   missed,
		}
	}
	return output
}

func workflowArtifactRef(
	selection basesession.ArtifactSelection,
) artifactModel.ArtifactRef {
	return artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(selection.RootID),
		ArtifactID: artifactModel.ArtifactID(selection.ArtifactID),
	}
}

func workflowEntryInput(
	schema jsonutil.CanonicalValue,
) WorkflowEntryInput {
	output := WorkflowEntryInput{
		Schema:       schema.Clone(),
		SupportsJSON: true,
	}
	if len(schema) == 0 {
		return output
	}
	if value, boolean := workflowEntryBooleanSchema(schema); boolean {
		if !value {
			output.SupportsJSON = false
			output.UnavailableReason = "This Workflow does not accept business input."
		}
		// Boolean schemas do not describe an editable business-object shape.
		// In particular, Base Workflow uses `inputSchema: true` while its
		// meaningful user input is the shared conversation message.
		return output
	}

	var root map[string]json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(schema, &root); err != nil ||
		root == nil {
		output.Available = true
		output.Required = true
		return output
	}

	var properties map[string]json.RawMessage
	_ = jsonutil.DecodeCanonicalInto(root["properties"], &properties)

	var required []string
	_ = jsonutil.DecodeCanonicalInto(root["required"], &required)

	if defaultValue, found := root["default"]; found {
		if value, err := jsonutil.CanonicalValueFrom(defaultValue); err == nil {
			output.DefaultValue = value
		}
	}

	output.Required = len(required) != 0
	output.Available = output.Required || len(properties) != 0
	return output
}

func workflowEntryBooleanSchema(
	schema jsonutil.CanonicalValue,
) (v, b bool) {
	raw := bytes.TrimSpace(schema)
	switch {
	case bytes.Equal(raw, []byte("true")):
		return true, true
	case bytes.Equal(raw, []byte("false")):
		return false, true
	}

	var root map[string]json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(raw, &root); err != nil ||
		len(root) != 2 {
		return false, false
	}
	if _, found := root["$schema"]; !found {
		return false, false
	}
	allOf, found := root["allOf"]
	if !found {
		return false, false
	}
	var values []json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(allOf, &values); err != nil ||
		len(values) != 1 {
		return false, false
	}

	switch string(bytes.TrimSpace(values[0])) {
	case "true":
		return true, true
	case "false":
		return false, true
	default:
		return false, false
	}
}

func workflowParticipantKindForTarget(
	value workflowsessionRuntime.WorkflowTargetKind,
) WorkflowParticipantKind {
	switch value {
	case workflowsessionRuntime.WorkflowTargetAgent:
		return WorkflowParticipantKindAgent
	case workflowsessionRuntime.WorkflowTargetModel:
		return WorkflowParticipantKindModel
	case workflowsessionRuntime.WorkflowTargetTool,
		workflowsessionRuntime.WorkflowTargetMCPTool,
		workflowsessionRuntime.WorkflowTargetProviderTool:
		return WorkflowParticipantKindTool
	case workflowsessionRuntime.WorkflowTargetWorkflow:
		return WorkflowParticipantKindWorkflow
	default:
		return WorkflowParticipantKindStep
	}
}

func workflowParticipantDisplayName(
	value string,
	kind WorkflowParticipantKind,
) string {
	value = strings.TrimSpace(value)
	if value == "" {
		switch kind {
		case WorkflowParticipantKindAgent:
			return "Agent"
		case WorkflowParticipantKindModel:
			return "Model"
		case WorkflowParticipantKindTool:
			return "Tool"
		case WorkflowParticipantKindWorkflow:
			return workflowDisplayName
		default:
			return "Workflow step"
		}
	}

	var words []string
	for _, part := range strings.FieldsFunc(value, func(r rune) bool {
		return r == '-' || r == '_' || r == '.'
	}) {
		if part == "" {
			continue
		}
		words = append(words, strings.ToUpper(part[:1])+part[1:])
	}
	if len(words) == 0 {
		return "Workflow step"
	}
	return strings.Join(words, " ")
}

func workflowPreparationDestinations(
	program workflowsessionRuntime.WorkflowProgram,
) (
	[]WorkflowPreparationDestination,
	[]WorkflowPreparationDiagnostic,
) {
	output := []WorkflowPreparationDestination{}
	diagnostics := []WorkflowPreparationDiagnostic{}
	_ = workflowsessionRuntime.WalkWorkflowBlock(
		&program.Root,
		workflowsessionRuntime.WorkflowTreeVisitor{
			OnStep: func(node workflowsessionRuntime.WorkflowStepNode) error {
				if node.Step.Call == nil ||
					node.Step.Call.DeclarationPath == "" {
					return nil
				}
				targetName := ""
				if node.Step.Call.Target.Kind == workflowsessionRuntime.WorkflowValueLiteral {
					targetName, _ = jsonutil.DecodeCanonicalValue[string](
						node.Step.Call.Target.Literal,
					)
				}
				target := program.Targets[targetName]
				kind := workflowParticipantKindForTarget(target.Kind)
				displayName := workflowParticipantDisplayName(
					targetName,
					kind,
				)
				if strings.HasPrefix(targetName, "destination-target-") {
					displayName = workflowParticipantDisplayName("", kind)
				}
				destination := WorkflowPreparationDestination{
					Destination: workflowsessionRuntime.WorkflowDestinationRef{
						Kind:     workflowsessionRuntime.WorkflowDestinationKindCall,
						CallPath: node.Step.Call.DeclarationPath,
					},
					DisplayName:       displayName,
					TargetKind:        kind,
					TargetDisplayName: displayName,
					Contributions:     []WorkflowPreparationContribution{},
					ContextEligibility: workflowPreparationContextEligibility(
						*node.Step.Call,
					),
					Capabilities: workflowPreparationCapabilities(
						target,
						*node.Step.Call,
					),
				}
				plan, prepared := workflowPreparationContributionPlan(
					*node.Step.Call,
					targetName,
				)
				if prepared {
					destination.Contributions = workflowPreparationContributions(plan)
					if owner, found := workflowPreparationModelOwner(plan); found {
						destination.ModelDisplayName = effectiveModelDisplayName
						destination.ModelSource = workflowPreparationOwnerLabel(owner)
						destination.ConfigurationSource = workflowPreparationOwnerLabel(owner)
					}
					destinationRef := destination.Destination
					diagnostics = append(
						diagnostics,
						workflowPreparationContributionDiagnostics(
							destinationRef,
							plan,
						)...,
					)
				} else {
					destination.Contributions = workflowPreparationTargetContribution(target)
					destination.ConfigurationSource = "Workflow target"
					if destination.Capabilities.ModelRequired {
						destination.ModelDisplayName = effectiveModelDisplayName
						destination.ModelSource = workflowPreparationSource
					}
				}
				output = append(output, destination)
				return nil
			},
		},
	)
	return output, diagnostics
}

func workflowPreparationContributionPlan(
	call workflowsessionRuntime.WorkflowCall,
	targetName string,
) (basesession.PreparedContributionPlan, bool) {
	if call.LLMTemplate != nil {
		value, found := call.LLMTemplate.PreparedTargets[targetName]
		return value, found
	}
	if call.CapturedLLMInvocation != nil {
		value, found := call.CapturedLLMInvocation.PreparedTargets[targetName]
		return value, found
	}
	return basesession.PreparedContributionPlan{}, false
}

func workflowPreparationCapabilities(
	target workflowsessionRuntime.WorkflowTarget,
	call workflowsessionRuntime.WorkflowCall,
) WorkflowPreparationCapabilities {
	output := WorkflowPreparationCapabilities{}
	switch target.Kind {
	case workflowsessionRuntime.WorkflowTargetModel,
		workflowsessionRuntime.WorkflowTargetAgent,
		workflowsessionRuntime.WorkflowTargetProviderTool:
		output.ModelRequired = true
		output.SupportsInvocationConfiguration = true
		output.SupportsTurnLimits = true
	case workflowsessionRuntime.WorkflowTargetTool,
		workflowsessionRuntime.WorkflowTargetMCPTool:
		output.SupportsDirectOperationSettings = true
	default:
	}

	forms := make(map[string]struct{})
	for _, contract := range []*workflowsessionRuntime.WorkflowCallableInterface{
		target.Contract,
		call.Contract,
		call.SetContract,
	} {
		if contract == nil {
			continue
		}
		for _, context := range contract.Context {
			forms[context.Name] = struct{}{}
		}
	}
	for name := range forms {
		output.ContextForms = append(output.ContextForms, name)
	}
	sort.Strings(output.ContextForms)
	return output
}

func workflowPreparationContextEligibility(
	call workflowsessionRuntime.WorkflowCall,
) []WorkflowPreparationContextEligibility {
	if call.Context.Kind != workflowsessionRuntime.WorkflowValueObject {
		return []WorkflowPreparationContextEligibility{}
	}

	output := make(
		[]WorkflowPreparationContextEligibility,
		0,
		len(call.Context.Object),
	)
	for _, value := range call.Context.Object {
		output = append(output, WorkflowPreparationContextEligibility{
			Name:      value.Key,
			Available: true,
			Reason:    "Declared Workflow context is prepared for this destination.",
		})
	}
	return output
}

func workflowPreparationModelOwner(
	plan basesession.PreparedContributionPlan,
) (basesession.ConfigurationOwner, bool) {
	if plan.Model == nil {
		return "", false
	}
	key := basesession.PreparedContributionKey(
		basesession.PreparedContributionKindModel,
		*plan.Model,
	)
	return workflowPreparationContributionOwner(
		plan,
		basesession.PreparedContributionKindModel,
		key,
		basesession.ConfigurationOwnerInvocation,
	), true
}

func workflowPreparationContributionOwner(
	plan basesession.PreparedContributionPlan,
	kind basesession.PreparedContributionKind,
	key string,
	fallback basesession.ConfigurationOwner,
) basesession.ConfigurationOwner {
	for _, value := range plan.ContributionOrder {
		if value.Kind == kind && value.Key == key {
			return value.Owner
		}
	}
	return fallback
}

func workflowPreparationOwnerLabel(
	owner basesession.ConfigurationOwner,
) string {
	switch owner {
	case basesession.ConfigurationOwnerPlatform:
		return "Platform configuration"
	case basesession.ConfigurationOwnerModel:
		return "Model configuration"
	case basesession.ConfigurationOwnerAgent:
		return "Agent configuration"
	case basesession.ConfigurationOwnerWorkspace:
		return "Workspace configuration"
	case basesession.ConfigurationOwnerSession:
		return "Conversation configuration"
	case basesession.ConfigurationOwnerInvocation:
		return "Invocation configuration"
	case basesession.ConfigurationOwnerRun:
		return "Run configuration"
	case basesession.ConfigurationOwnerUser:
		return "User configuration"
	default:
		return workflowPreparationSource
	}
}

func workflowPreparationSelection(
	pin basesession.ArtifactPin,
) *basesession.ArtifactSelection {
	value := pin.Selection()
	return &value
}

func workflowPreparationDisplayName(
	value string,
	fallback string,
) string {
	if value = strings.TrimSpace(value); value != "" {
		return value
	}
	return fallback
}

type orderedWorkflowPreparationContribution struct {
	value    WorkflowPreparationContribution
	order    int
	sequence int
}

func workflowPreparationContributions(
	plan basesession.PreparedContributionPlan,
) []WorkflowPreparationContribution {
	values := make([]orderedWorkflowPreparationContribution, 0)
	appendValue := func(
		kind string,
		owner basesession.ConfigurationOwner,
		state WorkflowPreparationContributionState,
		selection *basesession.ArtifactSelection,
		displayName string,
		reason string,
		orderKind basesession.PreparedContributionKind,
		orderKey string,
	) {
		order := len(plan.ContributionOrder) + len(values)
		for index, item := range plan.ContributionOrder {
			if item.Kind == orderKind && item.Key == orderKey {
				order = index
				break
			}
		}
		values = append(values, orderedWorkflowPreparationContribution{
			value: WorkflowPreparationContribution{
				Kind:        kind,
				Owner:       owner,
				State:       state,
				Selection:   selection,
				DisplayName: displayName,
				Reason:      reason,
			},
			order:    order,
			sequence: len(values),
		})
	}

	if plan.Model != nil {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindModel,
			*plan.Model,
		)
		appendValue(
			"model",
			workflowPreparationContributionOwner(
				plan,
				basesession.PreparedContributionKindModel,
				key,
				basesession.ConfigurationOwnerInvocation,
			),
			WorkflowPreparationContributionIncluded,
			workflowPreparationSelection(*plan.Model),
			"Model",
			"",
			basesession.PreparedContributionKindModel,
			key,
		)
	}
	if plan.Agent != nil {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindAgent,
			*plan.Agent,
		)
		appendValue(
			"agent",
			workflowPreparationContributionOwner(
				plan,
				basesession.PreparedContributionKindAgent,
				key,
				basesession.ConfigurationOwnerInvocation,
			),
			WorkflowPreparationContributionIncluded,
			workflowPreparationSelection(*plan.Agent),
			"Agent",
			"",
			basesession.PreparedContributionKindAgent,
			key,
		)
	}
	if plan.Workspace != nil {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindWorkspace,
			*plan.Workspace,
		)
		appendValue(
			"workspace",
			workflowPreparationContributionOwner(
				plan,
				basesession.PreparedContributionKindWorkspace,
				key,
				basesession.ConfigurationOwnerWorkspace,
			),
			WorkflowPreparationContributionIncluded,
			workflowPreparationSelection(*plan.Workspace),
			"Workspace",
			"",
			basesession.PreparedContributionKindWorkspace,
			key,
		)
	}
	for _, value := range plan.Texts {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindText,
			value.Artifact,
		)
		state := WorkflowPreparationContributionIncluded
		reason := ""
		if !value.Included {
			state = WorkflowPreparationContributionExcluded
			reason = "Source is excluded by the accepted contribution policy."
		}
		appendValue(
			"instruction",
			value.Owner,
			state,
			workflowPreparationSelection(value.Artifact),
			workflowPreparationDisplayName(value.Label, "Instruction"),
			reason,
			basesession.PreparedContributionKindText,
			key,
		)
	}
	for _, value := range plan.Tools {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindTool,
			value.Artifact,
		)
		appendValue(
			"tool",
			value.Owner,
			WorkflowPreparationContributionIncluded,
			workflowPreparationSelection(value.Artifact),
			"Tool",
			"",
			basesession.PreparedContributionKindTool,
			key,
		)
	}
	for _, value := range plan.Skills {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindSkill,
			value.Artifact,
		)
		state := WorkflowPreparationContributionIncluded
		reason := ""
		if !value.Enabled && !value.Instructions {
			state = WorkflowPreparationContributionExcluded
			reason = "Skill is not enabled for this destination."
		}
		appendValue(
			"skill",
			value.Owner,
			state,
			workflowPreparationSelection(value.Artifact),
			"Skill",
			reason,
			basesession.PreparedContributionKindSkill,
			key,
		)
	}
	for _, value := range plan.MCP {
		key := basesession.PreparedContributionKey(
			basesession.PreparedContributionKindMCP,
			value.Server,
		)
		appendValue(
			"mcp",
			value.Owner,
			WorkflowPreparationContributionIncluded,
			workflowPreparationSelection(value.Server),
			workflowPreparationDisplayName(value.ServerDisplay, "MCP server"),
			"",
			basesession.PreparedContributionKindMCP,
			key,
		)
	}
	if plan.Workspace != nil &&
		(len(plan.WorkspaceInstructions) != 0 ||
			len(plan.WorkspaceContext) != 0) {
		key := basesession.PreparedWorkspacePromptKey(*plan.Workspace)
		appendValue(
			"workspaceContext",
			basesession.ConfigurationOwnerWorkspace,
			WorkflowPreparationContributionIncluded,
			workflowPreparationSelection(*plan.Workspace),
			"Workspace context",
			"",
			basesession.PreparedContributionKindWorkspacePrompt,
			key,
		)
	}

	sort.SliceStable(values, func(left, right int) bool {
		if values[left].order != values[right].order {
			return values[left].order < values[right].order
		}
		return values[left].sequence < values[right].sequence
	})

	output := make([]WorkflowPreparationContribution, 0, len(values))
	for _, value := range values {
		output = append(output, value.value)
	}
	return output
}

func workflowPreparationTargetContribution(
	target workflowsessionRuntime.WorkflowTarget,
) []WorkflowPreparationContribution {
	var (
		selection   *basesession.ArtifactSelection
		displayName string
		kind        string
	)

	switch target.Kind {
	case workflowsessionRuntime.WorkflowTargetTool,
		workflowsessionRuntime.WorkflowTargetMCPTool:
		kind = "directTool"
		if target.Artifact != nil {
			selection = workflowPreparationSelection(*target.Artifact)
		}
		if target.Tool != nil {
			displayName = target.Tool.DisplayName
		}
	case workflowsessionRuntime.WorkflowTargetProviderTool:
		kind = "providerTool"
		if target.ProviderTool != nil {
			selection = workflowPreparationSelection(target.ProviderTool.Artifact)
		}
	case workflowsessionRuntime.WorkflowTargetWorkflow:
		kind = "nestedWorkflow"
		if target.NestedProgram != nil && target.NestedProgram.Artifact != nil {
			selection = workflowPreparationSelection(*target.NestedProgram.Artifact)
		}
	case workflowsessionRuntime.WorkflowTargetAgent:
		kind = "agent"
		if target.Artifact != nil {
			selection = workflowPreparationSelection(*target.Artifact)
		}
	case workflowsessionRuntime.WorkflowTargetModel:
		kind = "model"
		if target.Artifact != nil {
			selection = workflowPreparationSelection(*target.Artifact)
		}
	default:
		return []WorkflowPreparationContribution{}
	}

	return []WorkflowPreparationContribution{{
		Kind:        kind,
		Owner:       basesession.ConfigurationOwnerInvocation,
		State:       WorkflowPreparationContributionIncluded,
		Selection:   selection,
		DisplayName: workflowPreparationDisplayName(displayName, "Workflow target"),
	}}
}

func workflowPreparationContributionDiagnostics(
	destination workflowsessionRuntime.WorkflowDestinationRef,
	plan basesession.PreparedContributionPlan,
) []WorkflowPreparationDiagnostic {
	output := make([]WorkflowPreparationDiagnostic, 0, len(plan.Diagnostics))
	for _, value := range plan.Diagnostics {
		subject := destination
		output = append(output, WorkflowPreparationDiagnostic{
			Code:     value.Code,
			Message:  value.Message,
			Severity: workflowPreparationSeverityFromBase(value.Severity),
			Subject: &WorkflowPreparationSubject{
				Destination: &subject,
			},
		})
	}
	return output
}

func workflowPreparationSeverityFromBase(
	value basesession.DiagnosticSeverity,
) WorkflowPreparationSeverity {
	switch value {
	case basesession.DiagnosticSeverityError:
		return WorkflowPreparationSeverityError
	case basesession.DiagnosticSeverityWarning:
		return WorkflowPreparationSeverityWarning
	default:
		return WorkflowPreparationSeverityInfo
	}
}

func workflowPreparationAttachmentEligibility(
	destinations []WorkflowEntryAttachmentDestination,
	input SubmitInput,
) (
	[]WorkflowPreparationAttachmentEligibility,
	[]WorkflowPreparationDiagnostic,
) {
	output := make([]WorkflowPreparationAttachmentEligibility, 0, len(destinations))
	index := make(map[string]int, len(destinations))
	runtimeDestinations := make(
		[]workflowsessionRuntime.WorkflowAttachmentDestination,
		0,
		len(destinations),
	)

	for _, destination := range destinations {
		value := WorkflowPreparationAttachmentEligibility{
			Destination: destination.Key,
			DisplayName: destination.DisplayName,
			Cardinality: destination.Cardinality,
			Modes:       append([]string(nil), destination.Modes...),
			Interaction: destination.Interaction,
			State:       WorkflowPreparationAttachmentAvailable,
		}
		index[destination.Key] = len(output)
		output = append(output, value)
		if destination.Kind == WorkflowAttachmentDestinationWorkflowData {
			runtimeDestinations = append(
				runtimeDestinations,
				workflowsessionRuntime.WorkflowAttachmentDestination{
					Key:         destination.Key,
					DisplayName: destination.DisplayName,
					Description: destination.Description,
					Cardinality: destination.Cardinality,
					Modes:       append([]string(nil), destination.Modes...),
					Interaction: destination.Interaction,
				},
			)
		}
	}

	if input.Message != nil {
		if sharedIndex, found := index[string(WorkflowAttachmentDestinationSharedMessage)]; found {
			value := &output[sharedIndex]
			value.AttachmentCount = len(input.Message.Attachments)
			value.SourceReferenceCount = len(
				input.Message.AttachmentReferences,
			)
			if value.AttachmentCount != 0 ||
				value.SourceReferenceCount != 0 {
				value.State = WorkflowPreparationAttachmentDeferred
				value.Reason = "Shared-message attachment capture occurs during Submit."
			}
		}
	}

	previewInputs := make(
		[]workflowsessionRuntime.WorkflowAttachmentInput,
		0,
		len(input.Attachments),
	)
	for _, value := range input.Attachments {
		previewInputs = append(
			previewInputs,
			workflowsessionRuntime.WorkflowAttachmentInput{
				Destination: value.Destination,
				Attachments: value.Attachments,
			},
		)
		if position, found := index[value.Destination]; found {
			output[position].AttachmentCount += len(value.Attachments)
			output[position].SourceReferenceCount += len(
				value.AttachmentReferences,
			)
		}
	}

	assessments, assessmentErr := workflowsessionRuntime.AssessWorkflowAttachmentInputs(
		runtimeDestinations,
		previewInputs,
	)
	if assessmentErr != nil {
		return output, []WorkflowPreparationDiagnostic{{
			Code:     "workflow_attachment_destination_invalid",
			Message:  assessmentErr.Error(),
			Severity: WorkflowPreparationSeverityError,
			Subject:  &WorkflowPreparationSubject{InputPath: "attachments"},
		}}
	}

	for _, assessment := range assessments {
		position, found := index[assessment.Destination]
		if !found {
			output = append(output, WorkflowPreparationAttachmentEligibility{
				Destination: assessment.Destination,
				DisplayName: "Workflow attachment",
				State:       WorkflowPreparationAttachmentInvalid,
				Reason:      assessment.Reason,
			})
			continue
		}
		value := &output[position]
		if !assessment.Accepted {
			value.State = WorkflowPreparationAttachmentInvalid
			value.Reason = assessment.Reason
			continue
		}
		if value.SourceReferenceCount == 0 &&
			value.AttachmentCount != 0 {
			value.State = WorkflowPreparationAttachmentAccepted
		}
	}

	for index := range output {
		value := &output[index]
		if value.Cardinality ==
			workflowsessionRuntime.WorkflowAttachmentCardinalityOne &&
			value.AttachmentCount+value.SourceReferenceCount > 1 {
			value.State = WorkflowPreparationAttachmentInvalid
			value.Reason = "Workflow attachment destination accepts one attachment."
			continue
		}
		if value.State == WorkflowPreparationAttachmentInvalid {
			continue
		}
		if value.SourceReferenceCount != 0 {
			value.State = WorkflowPreparationAttachmentRequiresCapture
			value.Reason = "Attachment source references are captured during Submit."
		}
	}

	diagnostics := make([]WorkflowPreparationDiagnostic, 0)
	seenDiagnostics := make(map[string]struct{})
	for _, value := range output {
		if value.State != WorkflowPreparationAttachmentInvalid {
			continue
		}
		if _, duplicate := seenDiagnostics[value.Destination]; duplicate {
			continue
		}
		seenDiagnostics[value.Destination] = struct{}{}
		diagnostics = append(diagnostics, WorkflowPreparationDiagnostic{
			Code:     "workflow_attachment_ineligible",
			Message:  value.Reason,
			Severity: WorkflowPreparationSeverityError,
			Subject: &WorkflowPreparationSubject{
				InputPath: "attachments/" + value.Destination,
			},
		})
	}
	return output, diagnostics
}

func workflowPreparationHasInvalidAttachment(
	values []WorkflowPreparationAttachmentEligibility,
) bool {
	for _, value := range values {
		if value.State == WorkflowPreparationAttachmentInvalid {
			return true
		}
	}
	return false
}

func workflowPreparationHasErrors(
	values []WorkflowPreparationDiagnostic,
) bool {
	for _, value := range values {
		if value.Severity == WorkflowPreparationSeverityError {
			return true
		}
	}
	return false
}
