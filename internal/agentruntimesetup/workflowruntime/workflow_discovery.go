package workflowruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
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
	chatWorkflowDisplayName   = "Chat Workflow"
	effectiveModelDisplayName = "Effective Model"
	workflowPreparationSource = "Workflow preparation"
	inputPathAttachments      = "attachments"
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
	Available         bool                    `json:"available"`
	UnavailableReason string                  `json:"unavailableReason,omitempty"`
	Schema            jsonutil.CanonicalValue `json:"schema,omitempty"`
	DefaultValue      jsonutil.CanonicalValue `json:"defaultValue,omitempty"`
	Required          bool                    `json:"required"`
	// PrimaryTextDestination is a declared RFC 6901 pointer into input.data.
	// A non-nil empty value identifies a root string input. Nil means that
	// composer text has no declared Workflow business-input destination.
	PrimaryTextDestination *string `json:"primaryTextDestination,omitempty"`
	SupportsJSON           bool    `json:"supportsJSON"`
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

	// Interaction applies only to workflow-data destinations. The implicit
	// shared-message destination is identified by Kind and omits this field.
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

// WorkflowPreparationModel is the authoritative readiness fact for one
// Model-bearing call destination. Frontends use it for display and gating;
// they must not synthesize an application-default Model selection.
type WorkflowPreparationModel struct {
	Required    bool                           `json:"required"`
	Ready       bool                           `json:"ready"`
	Selection   *basesession.ArtifactSelection `json:"selection,omitempty"`
	DisplayName string                         `json:"displayName,omitempty"`
	Source      string                         `json:"source,omitempty"`
	Reason      string                         `json:"reason,omitempty"`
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
	Model               *WorkflowPreparationModel                     `json:"model,omitempty"`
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
			DisplayName:  chatWorkflowDisplayName,
			Description:  "A standard chat response.",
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
	destinations, err := s.admission.workflowEntryDestinationsFromProgram(
		ctx,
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
	previewInput := request.Input
	if request.Input.UsePendingInput {
		if request.Input.Message != nil {
			return WorkflowPreparationSummary{}, errors.New(
				"saved next-turn input cannot be combined with a submitted message",
			)
		}
		if request.SessionID == "" {
			return WorkflowPreparationSummary{}, errors.New(
				"saved next-turn input requires a session",
			)
		}
		base, readErr := s.base.GetSession(ctx, request.SessionID)
		if readErr != nil {
			return WorkflowPreparationSummary{}, readErr
		}
		if base.PendingInput == nil {
			return WorkflowPreparationSummary{}, errors.New(
				"saved next-turn input is unavailable",
			)
		}
		previewInput.Message = &base.PendingInput.Input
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

	initialDestinations := workflowPreparationDestinationsFromEntry(entry, "")
	summary := WorkflowPreparationSummary{
		Entry:        entry,
		Participants: []WorkflowPreparationParticipant{},
		Destinations: initialDestinations,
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
		previewInput,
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
		previewInput.Attachments,
	)
	if attachmentErr != nil {
		summary.Diagnostics = append(
			summary.Diagnostics,
			WorkflowPreparationDiagnostic{
				Code:     "workflow_attachment_preview_invalid",
				Message:  attachmentErr.Error(),
				Severity: WorkflowPreparationSeverityError,
				Subject:  &WorkflowPreparationSubject{InputPath: inputPathAttachments},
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
	preferenceOverrides := []workflowsessionRuntime.WorkflowDestinationOverride{}
	if request.SessionID != "" {
		preferences, _, preferenceErr := s.workflow.GetWorkflowDestinationPreferences(
			ctx,
			request.SessionID,
			selection.Workflow,
		)
		if preferenceErr != nil {
			return WorkflowPreparationSummary{}, preferenceErr
		}
		preferenceOverrides = preferences.Overrides
	}
	effectiveOverrides := mergeSubmissionDestinationOverrides(
		preferenceOverrides,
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
		summary.Destinations = workflowPreparationDestinationsFromEntry(
			entry,
			prepareErr.Error(),
		)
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
	entryDestinations, destinationErr := s.admission.workflowEntryDestinationsFromProgram(
		ctx,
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
	summary.EffectiveModelCount = workflowPreparationReadyModelCount(destinations)
	summary.Ready = !workflowPreparationHasErrors(summary.Diagnostics)
	return summary, nil
}

func (s *SessionService) workflowSelectionForRequest(
	ctx context.Context,
	sessionID basesession.SessionID,
	explicit *WorkflowSelectionRequest,
) (WorkflowSelectionRequest, error) {
	if explicit != nil {
		return s.requestedSelection(ctx, explicit)
	}
	if sessionID == "" {
		return s.requestedSelection(ctx, nil)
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

// currentDefaultWorkflowSelection refreshes only the application-owned
// default selection. Explicit caller selections retain their supplied pins.
// Catalog lookup is advisory here. Workflow admission remains the final
// availability and pin-validation boundary.
func (s *SessionService) currentDefaultWorkflowSelection(
	ctx context.Context,
	configured basesession.ArtifactSelection,
) basesession.ArtifactSelection {
	options, err := s.ListWorkflowOptions(ctx)
	if err != nil {
		return configured
	}
	for _, option := range options {
		if option.Workflow.RootID != configured.RootID ||
			option.Workflow.ArtifactID != configured.ArtifactID {
			continue
		}
		if option.Availability != WorkflowOptionAvailabilityAvailable {
			return configured
		}
		return option.Workflow
	}
	return configured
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
		displayName = chatWorkflowDisplayName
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
		if s.config.DefaultWorkflow.RootID != "" ||
			s.config.DefaultWorkflow.ArtifactID != "" {
			ordinary = s.config.DefaultWorkflow
		} else {
			resolved, err := s.resolveDefaultWorkflow(ctx)
			if err != nil {
				return WorkflowEntryPresentation{}, err
			}
			ordinary = resolved
		}
	}
	if err := basesession.ValidateArtifactSelection(ordinary); err != nil {
		return WorkflowEntryPresentation{}, err
	}

	messageWorkflow := WorkflowCatalogOption{
		Workflow:           ordinary,
		DisplayName:        chatWorkflowDisplayName,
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

func workflowSharedMessageAttachmentDestination() WorkflowEntryAttachmentDestination {
	return WorkflowEntryAttachmentDestination{
		Key:         string(WorkflowAttachmentDestinationSharedMessage),
		DisplayName: "Shared message",
		Description: "Attach to the user message.",
		Kind:        WorkflowAttachmentDestinationSharedMessage,
		Default:     true,
		Cardinality: workflowsessionRuntime.WorkflowAttachmentCardinalityMany,
		Modes:       []string{"text", "image", "file"},
	}
}

func workflowEntryDescriptionFromProgram(
	option WorkflowCatalogOption,
	program workflowsessionRuntime.WorkflowProgram,
	bindings []WorkflowBindingDescriptor,
	destinations []WorkflowEntryDestination,
) WorkflowEntryDescription {
	output := WorkflowEntryDescription{
		Workflow:               option,
		Bindings:               bindings,
		Destinations:           destinations,
		AttachmentDestinations: []WorkflowEntryAttachmentDestination{workflowSharedMessageAttachmentDestination()},
		Participants:           []WorkflowEntryParticipant{},
		Triggers:               []WorkflowEntryTrigger{},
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
				Key: name,
				DisplayName: workflowUserFacingName(
					target.DisplayName,
					workflowParticipantDisplayName(name, kind),
				),
				Kind: kind,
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
		AttachmentDestinations: []WorkflowEntryAttachmentDestination{workflowSharedMessageAttachmentDestination()},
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
		output.UnavailableReason = "Workflow input schema does not expose an editable input shape."
		output.Required = true
		return output
	}

	primaryTextDestination, destinationErr := workflowPrimaryTextDestination(
		root,
	)
	if destinationErr != nil {
		output.UnavailableReason = destinationErr.Error()
		return output
	}
	if defaultValue, found := root["default"]; found {
		if value, err := jsonutil.CanonicalValueFrom(defaultValue); err == nil {
			output.DefaultValue = value
		}
	}

	properties := workflowSchemaProperties(root)
	required := workflowSchemaRequired(root)
	output.Required = len(required) != 0
	if primaryTextDestination != nil &&
		*primaryTextDestination == "" &&
		workflowSchemaAllowsString(root) {
		if _, hasDefault := root["default"]; !hasDefault {
			output.Required = true
		}
	}
	output.Available = output.Required ||
		len(properties) != 0 ||
		primaryTextDestination != nil
	output.PrimaryTextDestination = primaryTextDestination
	return output
}

const workflowPrimaryTextDestinationKeyword = "x-flexigpt-primaryTextDestination"

func workflowPrimaryTextDestination(
	schema map[string]json.RawMessage,
) (*string, error) {
	raw, declared, err := workflowSchemaExtension(
		schema,
		workflowPrimaryTextDestinationKeyword,
	)
	if err != nil {
		return nil, err
	}
	if !declared {
		if workflowSchemaAllowsString(schema) {
			root := ""
			return &root, nil
		}
		return nil, nil
	}

	var pointer string
	if err := jsonutil.DecodeCanonicalInto(raw, &pointer); err != nil ||
		strings.TrimSpace(pointer) != pointer {
		return nil, errors.New(
			"workflow primary text destination must be a normalized JSON Pointer",
		)
	}
	segments, err := workflowJSONPointerSegments(pointer)
	if err != nil {
		return nil, err
	}
	target, found := workflowSchemaAtPointer(schema, segments)
	if !found {
		return nil, errors.New(
			"workflow primary text destination is not a declared input property",
		)
	}
	if !workflowSchemaAllowsString(target) {
		return nil, errors.New(
			"workflow primary text destination must accept a string",
		)
	}
	return &pointer, nil
}

func workflowSchemaExtension(
	schema map[string]json.RawMessage,
	key string,
) (raw json.RawMessage, declared bool, err error) {
	var (
		value json.RawMessage
		found bool
	)
	var visit func(map[string]json.RawMessage) error
	visit = func(current map[string]json.RawMessage) error {
		if raw, present := current[key]; present {
			if found {
				return errors.New(
					"workflow primary text destination is declared more than once",
				)
			}
			value = raw
			found = true
		}
		for _, nested := range workflowSchemaAllOf(current) {
			var child map[string]json.RawMessage
			if jsonutil.DecodeCanonicalInto(nested, &child) != nil ||
				child == nil {
				continue
			}
			if err := visit(child); err != nil {
				return err
			}
		}
		return nil
	}
	if err := visit(schema); err != nil {
		return nil, false, err
	}
	return value, found, nil
}

func workflowSchemaAllOf(
	schema map[string]json.RawMessage,
) []json.RawMessage {
	raw, found := schema["allOf"]
	if !found {
		return nil
	}
	var values []json.RawMessage
	if jsonutil.DecodeCanonicalInto(raw, &values) != nil {
		return nil
	}
	return values
}

func workflowSchemaProperties(
	schema map[string]json.RawMessage,
) map[string]json.RawMessage {
	output := make(map[string]json.RawMessage)
	if raw, found := schema["properties"]; found {
		var values map[string]json.RawMessage
		if jsonutil.DecodeCanonicalInto(raw, &values) == nil {
			maps.Copy(output, values)
		}
	}
	for _, nested := range workflowSchemaAllOf(schema) {
		var child map[string]json.RawMessage
		if jsonutil.DecodeCanonicalInto(nested, &child) != nil ||
			child == nil {
			continue
		}
		for name, value := range workflowSchemaProperties(child) {
			if _, exists := output[name]; !exists {
				output[name] = value
			}
		}
	}
	return output
}

func workflowSchemaRequired(
	schema map[string]json.RawMessage,
) []string {
	seen := make(map[string]struct{})
	var add func(map[string]json.RawMessage)
	add = func(current map[string]json.RawMessage) {
		if raw, found := current["required"]; found {
			var values []string
			if jsonutil.DecodeCanonicalInto(raw, &values) == nil {
				for _, value := range values {
					seen[value] = struct{}{}
				}
			}
		}
		for _, nested := range workflowSchemaAllOf(current) {
			var child map[string]json.RawMessage
			if jsonutil.DecodeCanonicalInto(nested, &child) == nil &&
				child != nil {
				add(child)
			}
		}
	}
	add(schema)

	output := make([]string, 0, len(seen))
	for value := range seen {
		output = append(output, value)
	}
	sort.Strings(output)
	return output
}

func workflowSchemaAtPointer(
	schema map[string]json.RawMessage,
	segments []string,
) (map[string]json.RawMessage, bool) {
	current := schema
	for _, segment := range segments {
		raw, found := workflowSchemaProperties(current)[segment]
		if !found {
			return nil, false
		}
		var next map[string]json.RawMessage
		if jsonutil.DecodeCanonicalInto(raw, &next) != nil || next == nil {
			return nil, false
		}
		current = next
	}
	return current, true
}

func workflowSchemaAllowsString(
	schema map[string]json.RawMessage,
) bool {
	allowed, constrained := workflowSchemaStringCompatibility(schema)
	return constrained && allowed
}

func workflowSchemaStringCompatibility(
	schema map[string]json.RawMessage,
) (allowed, constrained bool) {
	if raw, found := schema["type"]; found {
		var value string
		if jsonutil.DecodeCanonicalInto(raw, &value) == nil {
			return value == "string", true
		}
		var values []string
		if jsonutil.DecodeCanonicalInto(raw, &values) == nil {
			if slices.Contains(values, "string") {
				return true, true
			}
		}
		return false, true
	}

	constrained = false
	for _, nested := range workflowSchemaAllOf(schema) {
		var child map[string]json.RawMessage
		if jsonutil.DecodeCanonicalInto(nested, &child) != nil ||
			child == nil {
			continue
		}
		allowed, childConstrained := workflowSchemaStringCompatibility(child)
		if !childConstrained {
			continue
		}
		constrained = true
		if !allowed {
			return false, true
		}
	}
	return constrained, constrained
}

func workflowJSONPointerSegments(pointer string) ([]string, error) {
	if pointer == "" {
		return nil, nil
	}
	if !strings.HasPrefix(pointer, "/") {
		return nil, errors.New(
			"workflow primary text destination must be an RFC 6901 JSON Pointer",
		)
	}

	raw := strings.Split(pointer[1:], "/")
	output := make([]string, 0, len(raw))
	for _, value := range raw {
		var decoded strings.Builder
		for index := 0; index < len(value); index++ {
			if value[index] != '~' {
				decoded.WriteByte(value[index])
				continue
			}
			if index+1 >= len(value) {
				return nil, errors.New(
					"workflow primary text destination has an invalid JSON Pointer escape",
				)
			}
			switch value[index+1] {
			case '0':
				decoded.WriteByte('~')
			case '1':
				decoded.WriteByte('/')
			default:
				return nil, errors.New(
					"workflow primary text destination has an invalid JSON Pointer escape",
				)
			}
			index++
		}
		output = append(output, decoded.String())
	}
	return output, nil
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
				displayName := workflowUserFacingName(
					target.DisplayName,
					workflowParticipantDisplayName(targetName, kind),
				)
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
				if destination.Capabilities.ModelRequired {
					model := workflowPreparationModel(plan, prepared)
					destination.Model = &model
					destination.ModelDisplayName = model.DisplayName
					destination.ModelSource = model.Source
				}
				if prepared {
					destination.Contributions = workflowPreparationContributions(plan)
					if destination.Model != nil && destination.Model.Ready {
						destination.ConfigurationSource = destination.Model.Source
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

func workflowPreparationDestinationsFromEntry(
	entry WorkflowEntryDescription,
	reason string,
) []WorkflowPreparationDestination {
	output := make(
		[]WorkflowPreparationDestination,
		0,
		len(entry.Destinations),
	)
	for _, value := range entry.Destinations {
		kind := WorkflowParticipantKindStep
		if len(value.TargetKinds) == 1 {
			kind = value.TargetKinds[0]
		}
		destination := WorkflowPreparationDestination{
			Destination:        value.Destination,
			DisplayName:        value.DisplayName,
			TargetKind:         kind,
			TargetDisplayName:  value.DisplayName,
			Contributions:      []WorkflowPreparationContribution{},
			ContextEligibility: []WorkflowPreparationContextEligibility{},
			Capabilities: WorkflowPreparationCapabilities{
				SupportsInvocationConfiguration: value.Capabilities.SetConfiguration,
				SupportsDirectOperationSettings: value.Capabilities.SetDirectSettings,
			},
		}
		if value.Capabilities.SetConfiguration {
			message := reason
			if message == "" {
				message = "Model preparation has not run."
			}
			destination.Capabilities.ModelRequired = true
			destination.Capabilities.SupportsTurnLimits = true
			destination.Model = &WorkflowPreparationModel{
				Required:    true,
				DisplayName: effectiveModelDisplayName,
				Reason:      message,
			}
			destination.ModelDisplayName = effectiveModelDisplayName
		}
		output = append(output, destination)
	}
	return output
}

func workflowPreparationModel(
	plan basesession.PreparedContributionPlan,
	prepared bool,
) WorkflowPreparationModel {
	output := WorkflowPreparationModel{
		Required:    true,
		DisplayName: effectiveModelDisplayName,
	}
	if !prepared {
		output.Reason = "Model preparation has not run."
		return output
	}
	if plan.Model == nil {
		output.Reason = "No effective Model selection is available."
		return output
	}

	selection := plan.Model.Selection()
	owner, _ := workflowPreparationModelOwner(plan)
	output.Ready = true
	output.Selection = &selection
	output.Source = workflowPreparationOwnerLabel(owner)
	return output
}

func workflowPreparationReadyModelCount(
	destinations []WorkflowPreparationDestination,
) int {
	count := 0
	for _, destination := range destinations {
		if destination.Model != nil && destination.Model.Ready {
			count++
		}
	}
	return count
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
		return "Application default Model"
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

	messageInput, workflowInputs, splitErr := splitWorkflowAttachmentSubmissionInputs(
		input.Message,
		input.Attachments,
	)
	if splitErr != nil {
		return output, []WorkflowPreparationDiagnostic{{
			Code:     "workflow_attachment_destination_invalid",
			Message:  splitErr.Error(),
			Severity: WorkflowPreparationSeverityError,
			Subject:  &WorkflowPreparationSubject{InputPath: inputPathAttachments},
		}}
	}

	if messageInput != nil {
		if sharedIndex, found := index[string(WorkflowAttachmentDestinationSharedMessage)]; found {
			value := &output[sharedIndex]
			value.AttachmentCount = len(messageInput.Attachments)
			value.SourceReferenceCount = len(
				messageInput.AttachmentReferences,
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
		len(workflowInputs),
	)
	for _, value := range workflowInputs {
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
			Subject:  &WorkflowPreparationSubject{InputPath: inputPathAttachments},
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
				InputPath: inputPathAttachments + "/" + value.Destination,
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
