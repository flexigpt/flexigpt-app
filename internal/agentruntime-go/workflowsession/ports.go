package workflowsession

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type WorkflowPortDirection string

const (
	WorkflowPortDirectionInput  WorkflowPortDirection = "input"
	WorkflowPortDirectionOutput WorkflowPortDirection = "output"
)

type WorkflowPortAccess string

const (
	WorkflowPortAccessRead      WorkflowPortAccess = "read"
	WorkflowPortAccessWrite     WorkflowPortAccess = "write"
	WorkflowPortAccessReadWrite WorkflowPortAccess = "read-write"
)

type WorkflowPort struct {
	Name    string             `json:"name"`
	Channel string             `json:"channel"`
	Access  WorkflowPortAccess `json:"access"`
}

type WorkflowPortBinding struct {
	Name    string             `json:"name"`
	Channel string             `json:"channel"`
	Access  WorkflowPortAccess `json:"access"`
}

type PortPlan struct {
	Name            string                  `json:"name"`
	Direction       WorkflowPortDirection   `json:"direction"`
	Stream          bool                    `json:"stream,omitempty"`
	Schema          jsonutil.CanonicalValue `json:"schema"`
	ChannelSchema   jsonutil.CanonicalValue `json:"channelSchema"`
	Channel         string                  `json:"channel"`
	Access          WorkflowPortAccess      `json:"access"`
	MaxMessages     int                     `json:"maxMessages,omitempty"`
	MaxBytes        int                     `json:"maxBytes,omitempty"`
	OwnerFrameID    ProgramFrameID          `json:"ownerFrameID,omitempty"`
	ParentFrameID   ProgramFrameID          `json:"parentFrameID,omitempty"`
	DeclarationPath string                  `json:"declarationPath,omitempty"`
}

type PortInput struct {
	Name     string                    `json:"name"`
	Channel  string                    `json:"channel"`
	Cursor   uint64                    `json:"cursor,omitempty"`
	Values   []jsonutil.CanonicalValue `json:"values,omitempty"`
	Streamed bool                      `json:"streamed,omitempty"`
	Captured bool                      `json:"captured,omitempty"`
}

type PortStream struct {
	Name         string    `json:"name"`
	NextSequence uint64    `json:"nextSequence"`
	AttemptID    AttemptID `json:"attemptID,omitempty"`
}

// ChannelForward is a durable published-port bridge. SourceChannel belongs to
// the child Workflow invocation. TargetChannel belongs to its caller. Runtime
// copies only semantic channel records through this bridge.
type ChannelForward struct {
	SourceChannel     string                  `json:"sourceChannel"`
	TargetExecutionID ExecutionID             `json:"targetExecutionID"`
	TargetChannel     string                  `json:"targetChannel"`
	PortName          string                  `json:"portName"`
	Stream            bool                    `json:"stream,omitempty"`
	Schema            jsonutil.CanonicalValue `json:"schema"`
	ChannelSchema     jsonutil.CanonicalValue `json:"channelSchema"`
	MaxMessages       int                     `json:"maxMessages,omitempty"`
	MaxBytes          int                     `json:"maxBytes,omitempty"`

	ReceivingWorkItemID  WorkItemID     `json:"receivingWorkItemID,omitempty"`
	ReceivingFrameID     ProgramFrameID `json:"receivingFrameID,omitempty"`
	ReceivingBudgetScope string         `json:"receivingBudgetScope,omitempty"`
}

func (m FramePortDeliveryMode) Validate() error {
	switch m {
	case "",
		FramePortDeliveryModeDeliver,
		FramePortDeliveryModeForwardOnly:
		return nil
	default:
		return errors.New("frame port delivery mode is invalid")
	}
}

func (m ProgramFramePortBoundary) Validate() error {
	switch m {
	case ProgramFramePortBoundaryNone,
		ProgramFramePortBoundaryPublishedWorkflow:
		return nil
	default:
		return errors.New("program frame port boundary is invalid")
	}
}

func (m FramePortDeliveryMode) DeliversFinalOutput() bool {
	return m != FramePortDeliveryModeForwardOnly
}

type PortPlanValidator interface {
	ValidatePortPlans(
		ctx context.Context,
		request WorkDispatchRequest,
	) error
}

func (p WorkflowPort) Validate() error {
	if err := validateID("workflow port name", p.Name); err != nil {
		return err
	}
	if err := validateID("workflow port channel", p.Channel); err != nil {
		return err
	}
	switch p.Access {
	case WorkflowPortAccessRead,
		WorkflowPortAccessWrite,
		WorkflowPortAccessReadWrite:
	default:
		return errors.New("workflow port access is invalid")
	}
	return nil
}

func (p WorkflowPortBinding) Validate() error {
	if err := validateID("workflow call port name", p.Name); err != nil {
		return err
	}
	if err := validateID("workflow call port channel", p.Channel); err != nil {
		return err
	}
	switch p.Access {
	case WorkflowPortAccessRead,
		WorkflowPortAccessWrite,
		WorkflowPortAccessReadWrite:
	default:
		return errors.New("workflow call port access is invalid")
	}
	return nil
}

func (p PortPlan) Validate() error {
	if err := validateID("port plan name", p.Name); err != nil {
		return err
	}
	if err := validateID("port plan channel", p.Channel); err != nil {
		return err
	}
	switch p.Direction {
	case WorkflowPortDirectionInput:
		if p.Access != WorkflowPortAccessRead {
			return errors.New("input port plan requires read access")
		}
	case WorkflowPortDirectionOutput:
		if p.Access != WorkflowPortAccessWrite {
			return errors.New("output port plan requires write access")
		}
	default:
		return errors.New("port plan direction is invalid")
	}
	if len(p.Schema) == 0 || !p.Schema.Valid() {
		return errors.New("port plan schema is invalid")
	}
	if len(p.ChannelSchema) == 0 || !p.ChannelSchema.Valid() {
		return errors.New("port plan channel schema is invalid")
	}
	if p.MaxMessages < 0 || p.MaxBytes < 0 {
		return errors.New("port plan retention limit is invalid")
	}
	if p.OwnerFrameID != "" {
		if err := validateID(
			"port plan owner frame ID",
			string(p.OwnerFrameID),
		); err != nil {
			return err
		}
	}
	if p.ParentFrameID != "" {
		if err := validateID(
			"port plan parent frame ID",
			string(p.ParentFrameID),
		); err != nil {
			return err
		}
	}
	return nil
}

func (p PortInput) Validate() error {
	if err := validateID("port input name", p.Name); err != nil {
		return err
	}
	if err := validateID("port input channel", p.Channel); err != nil {
		return err
	}
	for _, value := range p.Values {
		if !value.Valid() {
			return errors.New("port input value is invalid")
		}
	}
	if p.Captured && p.Cursor == 0 && len(p.Values) != 0 {
		return errors.New("captured port input values have no cursor")
	}
	return nil
}

func (p PortStream) Validate() error {
	if err := validateID("port stream name", p.Name); err != nil {
		return err
	}
	if p.NextSequence == 0 {
		return errors.New("port stream sequence is invalid")
	}
	if p.AttemptID != "" {
		return validateID("port stream attempt ID", string(p.AttemptID))
	}
	return nil
}

func (f ChannelForward) Validate() error {
	if err := validateID("channel forward source channel", f.SourceChannel); err != nil {
		return err
	}
	if err := validateID(
		"channel forward target execution ID",
		string(f.TargetExecutionID),
	); err != nil {
		return err
	}
	if err := validateID("channel forward target channel", f.TargetChannel); err != nil {
		return err
	}
	if err := validateID("channel forward port name", f.PortName); err != nil {
		return err
	}
	if len(f.Schema) == 0 || !f.Schema.Valid() {
		return errors.New("channel forward port schema is invalid")
	}
	if len(f.ChannelSchema) == 0 || !f.ChannelSchema.Valid() {
		return errors.New("channel forward channel schema is invalid")
	}
	if f.MaxMessages < 0 || f.MaxBytes < 0 {
		return errors.New("channel forward retention limit is invalid")
	}
	if f.ReceivingWorkItemID != "" {
		if err := validateID(
			"channel forward receiving work item ID",
			string(f.ReceivingWorkItemID),
		); err != nil {
			return err
		}
	}
	if f.ReceivingFrameID != "" {
		if err := validateID(
			"channel forward receiving frame ID",
			string(f.ReceivingFrameID),
		); err != nil {
			return err
		}
	}
	if f.ReceivingBudgetScope != "" {
		if err := validateID(
			"channel forward receiving budget scope",
			f.ReceivingBudgetScope,
		); err != nil {
			return err
		}
	}
	return nil
}

func portAccessForDirection(
	direction WorkflowPortDirection,
) (WorkflowPortAccess, error) {
	switch direction {
	case WorkflowPortDirectionInput:
		return WorkflowPortAccessRead, nil
	case WorkflowPortDirectionOutput:
		return WorkflowPortAccessWrite, nil
	default:
		return "", errors.New("port direction is invalid")
	}
}

func portStreamIndex(
	values []PortStream,
	name string,
) int {
	for index := range values {
		if values[index].Name == name {
			return index
		}
	}
	return -1
}

func clonePortPlans(values []PortPlan) []PortPlan {
	if len(values) == 0 {
		return nil
	}
	output := make([]PortPlan, len(values))
	for index := range values {
		output[index] = values[index]
		output[index].Schema = values[index].Schema.Clone()
		output[index].ChannelSchema = values[index].ChannelSchema.Clone()
		output[index].DeclarationPath = values[index].DeclarationPath
	}
	return output
}

func clonePortInputs(values []PortInput) []PortInput {
	if len(values) == 0 {
		return nil
	}
	output := make([]PortInput, len(values))
	for index := range values {
		output[index] = values[index]
		output[index].Values = make([]jsonutil.CanonicalValue, len(values[index].Values))
		for valueIndex := range values[index].Values {
			output[index].Values[valueIndex] = values[index].Values[valueIndex].Clone()
		}
	}
	return output
}

func validateUniqueWorkflowPortBindings(
	values []WorkflowPortBinding,
) error {
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if err := value.Validate(); err != nil {
			return err
		}
		if _, found := seen[value.Name]; found {
			return errors.New("workflow call port binding is duplicated")
		}
		seen[value.Name] = struct{}{}
	}
	return nil
}

func validateUniquePortPlans(values []PortPlan) error {
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if err := value.Validate(); err != nil {
			return err
		}
		if _, found := seen[value.Name]; found {
			return errors.New("port plan is duplicated")
		}
		seen[value.Name] = struct{}{}
	}
	return nil
}

func validateUniquePortInputs(values []PortInput) error {
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if err := value.Validate(); err != nil {
			return err
		}
		if _, found := seen[value.Name]; found {
			return errors.New("port input is duplicated")
		}
		seen[value.Name] = struct{}{}
	}
	return nil
}

func portSchemaCompatible(
	portSchema jsonutil.CanonicalValue,
	channelSchema jsonutil.CanonicalValue,
) error {
	if len(portSchema) == 0 || len(channelSchema) == 0 {
		return errors.New("port or channel schema is unavailable")
	}
	compatible, err := jsonutil.JSONSchemaTypesMayIntersect(
		[]byte(portSchema),
		[]byte(channelSchema),
	)
	if err != nil {
		return err
	}
	if !compatible {
		return errors.New("port and channel schemas have disjoint JSON types")
	}
	return nil
}

func portPlanError(
	code string,
	message string,
) *SanitizedError {
	return &SanitizedError{
		Code:     code,
		Category: ErrorCategoryValidation,
		Message:  message,
	}
}
