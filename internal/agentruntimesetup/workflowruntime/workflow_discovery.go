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

const workflowDisplayName = "Workflow"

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

type WorkflowEntryTrigger struct {
	Name        string `json:"name"`
	DisplayName string `json:"displayName"`
	Description string `json:"description,omitempty"`
}

type WorkflowEntryDescription struct {
	Workflow               WorkflowCatalogOption                `json:"workflow"`
	Input                  *WorkflowEntryInput                  `json:"input,omitempty"`
	Participants           []WorkflowEntryParticipant           `json:"participants"`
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

type WorkflowPreparationDestination struct {
	Destination       workflowsessionRuntime.WorkflowDestinationRef `json:"destination"`
	DisplayName       string                                        `json:"displayName"`
	TargetKind        WorkflowParticipantKind                       `json:"targetKind"`
	TargetDisplayName string                                        `json:"targetDisplayName"`
	ModelDisplayName  string                                        `json:"modelDisplayName,omitempty"`
	ModelSource       string                                        `json:"modelSource,omitempty"`
}

type WorkflowPreparationSummary struct {
	Entry               WorkflowEntryDescription         `json:"entry"`
	Ready               bool                             `json:"ready"`
	EffectiveModelCount int                              `json:"effectiveModelCount"`
	Participants        []WorkflowPreparationParticipant `json:"participants"`
	Destinations        []WorkflowPreparationDestination `json:"destinations"`
	Diagnostics         []WorkflowPreparationDiagnostic  `json:"diagnostics,omitempty"`
}

type WorkflowBindingOptionRequest struct {
	SessionID  basesession.SessionID           `json:"sessionID,omitempty"`
	Selection  *WorkflowSelectionRequest       `json:"selection,omitempty"`
	BindingKey string                          `json:"bindingKey"`
	Candidates []basesession.ArtifactSelection `json:"candidates,omitempty"`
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
	if option.Availability == WorkflowOptionAvailabilityUnavailable {
		return unavailableWorkflowEntryDescription(option), nil
	}

	effectiveConfiguration := basesession.SessionConfiguration{}
	if request.SessionID != "" {
		baseSession, readErr := s.base.GetSession(ctx, request.SessionID)
		if readErr != nil {
			return WorkflowEntryDescription{}, readErr
		}
		effectiveConfiguration = baseSession.Defaults
	}
	bindings := s.effectiveWorkflowBindings(
		selection.Bindings,
		effectiveConfiguration,
		nil,
	)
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

	return workflowEntryDescriptionFromProgram(option, program, binds), nil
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

	attachmentInputs, attachmentErr := workflowAttachmentPreviewInputs(
		request.Input.Attachments,
	)
	if attachmentErr != nil {
		return WorkflowPreparationSummary{}, attachmentErr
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
	summary.Entry = workflowEntryDescriptionFromProgram(
		option,
		program,
		bindingDescriptors,
	)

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
			participant.ModelDisplayName = "Effective Model"
			participant.ModelSource = "Workflow preparation"
		default:
		}
		summary.Participants = append(summary.Participants, participant)
	}

	summary.Destinations = workflowPreparationDestinations(
		program,
	)
	summary.Ready = true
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
) WorkflowEntryDescription {
	output := WorkflowEntryDescription{
		Workflow: option,
		Bindings: bindings,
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
		output.Triggers = append(
			output.Triggers,
			WorkflowEntryTrigger{
				Name: trigger.Name,
				DisplayName: workflowParticipantDisplayName(
					trigger.Name,
					WorkflowParticipantKindStep,
				),
			},
		)
	}
	return output
}

func unavailableWorkflowEntryDescription(
	option WorkflowCatalogOption,
) WorkflowEntryDescription {
	return WorkflowEntryDescription{
		Workflow:               option,
		Participants:           []WorkflowEntryParticipant{},
		Bindings:               []WorkflowBindingDescriptor{},
		AttachmentDestinations: []WorkflowEntryAttachmentDestination{},
		Triggers:               []WorkflowEntryTrigger{},
	}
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
) []WorkflowPreparationDestination {
	output := []WorkflowPreparationDestination{}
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
				}
				switch target.Kind {
				case workflowsessionRuntime.WorkflowTargetModel,
					workflowsessionRuntime.WorkflowTargetAgent,
					workflowsessionRuntime.WorkflowTargetProviderTool:
					destination.ModelDisplayName = "Effective Model"
					destination.ModelSource = "Workflow preparation"
				default:
				}
				output = append(output, destination)
				return nil
			},
		},
	)
	return output
}
