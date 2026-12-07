package basesession

import (
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const artifactPinKeySeparator = "\x00"

func (p TurnExecutionPolicy) Validate() error {
	switch p.Mode {
	case "",
		TurnExecutionModeAgent,
		TurnExecutionModeSingleModel:
		return nil
	default:
		return errors.New("turn execution policy is invalid")
	}
}

func ValidateID(subject, value string) error {
	if strings.TrimSpace(value) == "" ||
		strings.TrimSpace(value) != value ||
		!utf8.ValidString(value) ||
		strings.ContainsRune(value, 0) {
		return fmt.Errorf("invalid %s", subject)
	}
	return nil
}

func ValidateArtifactSelection(value ArtifactSelection) error {
	if err := ValidateID("artifact root id", value.RootID); err != nil {
		return err
	}
	if err := ValidateID("artifact id", value.ArtifactID); err != nil {
		return err
	}
	if value.ExpectedDigest != "" &&
		(strings.TrimSpace(value.ExpectedDigest) != value.ExpectedDigest ||
			!utf8.ValidString(value.ExpectedDigest) ||
			strings.ContainsRune(value.ExpectedDigest, 0)) {
		return errors.New("artifact expected digest is invalid")
	}
	return nil
}

func ValidateArtifactPin(value ArtifactPin) error {
	if err := ValidateID("artifact root id", value.RootID); err != nil {
		return err
	}
	if err := ValidateID("artifact id", value.ArtifactID); err != nil {
		return err
	}
	if value.Revision == 0 || strings.TrimSpace(value.Digest) == "" {
		return errors.New("artifact pin revision and digest are required")
	}
	return nil
}

// CheckArtifactSelectionPin compares the optional caller pin with a resolved
// Artifact pin. It deliberately does not validate either value. Callers own
// source availability and input validation; this function owns only the
// shared revision and definition-digest comparison behavior.
func CheckArtifactSelectionPin(
	selection ArtifactSelection,
	pin ArtifactPin,
) error {
	if selection.ExpectedRevision != 0 &&
		selection.ExpectedRevision != pin.Revision {
		return errors.New("selected artifact revision changed")
	}
	if selection.ExpectedDigest != "" &&
		selection.ExpectedDigest != pin.Digest {
		return errors.New("selected artifact definition changed")
	}
	return nil
}

func (s ToolSelection) Validate() error {
	if err := ValidateArtifactSelection(s.Artifact); err != nil {
		return err
	}
	if len(s.UserArguments) != 0 && !s.UserArguments.Valid() {
		return errors.New("tool user arguments are not canonical json")
	}
	return nil
}

// Validate checks the reusable semantic Tool binding. Runtime-specific
// execution state belongs to ToolCall and is intentionally not part of this
// shared binding contract.
func (b ToolBinding) Validate() error {
	switch b.Kind {
	case ToolBindingKindGo,
		ToolBindingKindMCP,
		ToolBindingKindSkill,
		ToolBindingKindProvider,
		ToolBindingKindUnresolved:
	default:
		return errors.New("tool binding kind is invalid")
	}
	if len(b.Data) != 0 && !b.Data.Valid() {
		return errors.New("tool binding data is not canonical json")
	}
	return nil
}

// Validate checks the common immutable Tool-call proposal used before either
// BaseSession or WorkflowSession applies its own lifecycle state.
func (p ToolCallProposal) Validate() error {
	if strings.TrimSpace(p.Name) == "" {
		return errors.New("tool call proposal name is required")
	}
	if len(p.Arguments) != 0 && !p.Arguments.Valid() {
		return errors.New("tool call proposal arguments are not canonical json")
	}
	return p.Binding.Validate()
}

func (p PreparedToolChoice) Validate() error {
	if len(p.Choice) == 0 || !p.Choice.Valid() {
		return errors.New("prepared provider tool choice is invalid")
	}
	return p.Proposal.Validate()
}

func (v CapturedInvocation) Validate() error {
	for _, choice := range v.ToolChoices {
		if err := choice.Validate(); err != nil {
			return err
		}
	}
	for _, order := range v.ContributionOrder {
		if err := order.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (s SkillSelectionState) Validate() error {
	if len(s.Enabled) == 0 {
		return errors.New("skill selection state has no enabled skills")
	}

	enabled := make(map[string]ArtifactPin, len(s.Enabled))
	for _, pin := range s.Enabled {
		if err := ValidateArtifactPin(pin); err != nil {
			return err
		}
		key := pin.RootID + artifactPinKeySeparator + pin.ArtifactID
		if current, duplicate := enabled[key]; duplicate {
			if current != pin {
				return errors.New("skill selection state has conflicting enabled skill pins")
			}
			return errors.New("skill selection state has duplicate enabled skills")
		}
		enabled[key] = pin
	}

	seenActive := make(map[string]struct{}, len(s.Active))
	for _, pin := range s.Active {
		if err := ValidateArtifactPin(pin); err != nil {
			return err
		}
		key := pin.RootID + artifactPinKeySeparator + pin.ArtifactID
		if _, duplicate := seenActive[key]; duplicate {
			return errors.New("skill selection state has duplicate active skills")
		}
		seenActive[key] = struct{}{}
		if enabledPin, found := enabled[key]; !found || enabledPin != pin {
			return errors.New("active skill is not part of the enabled skill selection")
		}
	}
	return nil
}

func (s Session) Validate() error {
	if err := ValidateID("session id", string(s.ID)); err != nil {
		return err
	}

	seenTurns := make(map[TurnID]struct{}, len(s.Turns))
	for _, turn := range s.Turns {
		if err := turn.Validate(s.ID); err != nil {
			return err
		}
		if _, duplicate := seenTurns[turn.ID]; duplicate {
			return fmt.Errorf("duplicate turn %q", turn.ID)
		}
		seenTurns[turn.ID] = struct{}{}
	}

	seenCommands := make(map[CommandID]struct{}, len(s.Commands))
	for _, command := range s.Commands {
		if err := ValidateID("command id", string(command.ID)); err != nil {
			return err
		}
		if strings.TrimSpace(command.Fingerprint) == "" ||
			command.RecordedAt.IsZero() {
			return errors.New("base session command record is invalid")
		}
		if _, duplicate := seenCommands[command.ID]; duplicate {
			return fmt.Errorf("duplicate command record %q", command.ID)
		}
		seenCommands[command.ID] = struct{}{}
	}

	return nil
}

func (s SessionTombstone) Validate() error {
	if err := ValidateID("session tombstone id", string(s.SessionID)); err != nil {
		return err
	}
	if s.DeletedAt.IsZero() {
		return errors.New("base session tombstone deletion time is required")
	}

	seen := make(map[CommandID]struct{}, len(s.Commands))
	for _, command := range s.Commands {
		if err := ValidateID("command id", string(command.ID)); err != nil {
			return err
		}
		if strings.TrimSpace(command.Fingerprint) == "" ||
			command.RecordedAt.IsZero() {
			return errors.New("base session tombstone command record is invalid")
		}
		if command.Receipt.SessionID != s.SessionID {
			return errors.New(
				"base session tombstone command belongs to another session",
			)
		}
		if _, duplicate := seen[command.ID]; duplicate {
			return fmt.Errorf(
				"duplicate base session tombstone command record %q",
				command.ID,
			)
		}
		seen[command.ID] = struct{}{}
	}
	return nil
}

func (t Turn) Validate(sessionID SessionID) error {
	if err := ValidateID("turn id", string(t.ID)); err != nil {
		return err
	}
	if t.SessionID != "" && t.SessionID != sessionID {
		return errors.New("base turn belongs to another session")
	}
	if err := validateTurnAdmission(t.Owner, t.Scope, t.Policy); err != nil {
		return err
	}

	// Model operations own their captured invocation facts. This lets a
	// continuation replace configuration without retaining prior Tool choices.
	return nil
}

func CloneSession(value Session) Session {
	cloned := jsonutil.CloneJSONInValue(value)
	for index := range value.Turns {
		cloned.Turns[index].Transcript = cloneConversationMessages(
			value.Turns[index].Transcript,
		)
	}
	for index := range value.Conversation.Messages {
		if index < len(cloned.Conversation.Messages) {
			cloned.Conversation.Messages[index].AttachmentReferences = jsonutil.CloneJSONInValue(
				value.Conversation.Messages[index].AttachmentReferences,
			)
		}
	}
	for turnIndex := range value.Turns {
		if turnIndex >= len(cloned.Turns) {
			break
		}
		cloned.Turns[turnIndex].Continuation.AttachmentReferences = jsonutil.CloneJSONInValue(
			value.Turns[turnIndex].Continuation.AttachmentReferences,
		)
		for opIndex := range value.Turns[turnIndex].ModelOperations {
			if opIndex >= len(cloned.Turns[turnIndex].ModelOperations) {
				break
			}
			srcOp := value.Turns[turnIndex].ModelOperations[opIndex]
			dstOp := &cloned.Turns[turnIndex].ModelOperations[opIndex]
			dstOp.Current.AttachmentReferences = jsonutil.CloneJSONInValue(srcOp.Current.AttachmentReferences)
			for histIndex := range srcOp.History {
				if histIndex < len(dstOp.History) {
					dstOp.History[histIndex].AttachmentReferences = jsonutil.CloneJSONInValue(
						srcOp.History[histIndex].AttachmentReferences,
					)
				}
			}
		}
	}
	return cloned
}

func CloneTurn(value Turn) Turn {
	cloned := jsonutil.CloneJSONInValue(value)
	cloned.Continuation.AttachmentReferences = jsonutil.CloneJSONInValue(value.Continuation.AttachmentReferences)
	cloned.Transcript = cloneConversationMessages(value.Transcript)

	for opIndex := range value.ModelOperations {
		if opIndex >= len(cloned.ModelOperations) {
			break
		}
		srcOp := value.ModelOperations[opIndex]
		dstOp := &cloned.ModelOperations[opIndex]
		dstOp.Current.AttachmentReferences = jsonutil.CloneJSONInValue(srcOp.Current.AttachmentReferences)
		for histIndex := range srcOp.History {
			if histIndex < len(dstOp.History) {
				dstOp.History[histIndex].AttachmentReferences = jsonutil.CloneJSONInValue(
					srcOp.History[histIndex].AttachmentReferences,
				)
			}
		}
	}
	return cloned
}
