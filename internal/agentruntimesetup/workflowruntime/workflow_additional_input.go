package workflowruntime

import (
	"encoding/json"
	"sort"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const workflowPreparationInputMaximumBytes = 2 << 20

type WorkflowAdditionalInputFieldState string

const (
	WorkflowAdditionalInputFieldStateValid   WorkflowAdditionalInputFieldState = "valid"
	WorkflowAdditionalInputFieldStateMissing WorkflowAdditionalInputFieldState = "missing"
	WorkflowAdditionalInputFieldStateInvalid WorkflowAdditionalInputFieldState = "invalid"
	WorkflowAdditionalInputFieldStateOmitted WorkflowAdditionalInputFieldState = "omitted"
)

type WorkflowAdditionalInputField struct {
	// Path is an RFC 6901 JSON Pointer. The empty string identifies the root
	// input value. It is used only when existing schema evaluation cannot
	// safely attribute an error to a narrower field.
	Path         string                            `json:"path"`
	Required     bool                              `json:"required"`
	State        WorkflowAdditionalInputFieldState `json:"state"`
	Value        jsonutil.CanonicalValue           `json:"value,omitempty"`
	DefaultValue jsonutil.CanonicalValue           `json:"defaultValue,omitempty"`
	Message      string                            `json:"message,omitempty"`
}

type WorkflowAdditionalInputPreparation struct {
	Available         bool                           `json:"available"`
	Required          bool                           `json:"required"`
	Valid             bool                           `json:"valid"`
	Fields            []WorkflowAdditionalInputField `json:"fields"`
	MissingFieldPaths []string                       `json:"missingFieldPaths,omitempty"`
	InvalidFieldPaths []string                       `json:"invalidFieldPaths,omitempty"`
	FirstErrorPath    string                         `json:"firstErrorPath,omitempty"`
}

// workflowAdditionalInputPreparation evaluates the existing Workflow input
// schema. It does not add submission validation. Runtime admission continues
// to validate the same schema before it accepts a Workflow ProgramSnapshot.
func workflowAdditionalInputPreparation(
	entry *WorkflowEntryInput,
	input jsonutil.CanonicalValue,
) (*WorkflowAdditionalInputPreparation, []WorkflowPreparationDiagnostic) {
	if entry == nil {
		return nil, nil
	}

	output := &WorkflowAdditionalInputPreparation{
		Available: entry.Available,
		Required:  entry.Required,
		Valid:     entry.Available,
		Fields:    []WorkflowAdditionalInputField{},
	}
	if !entry.Available {
		return output, nil
	}
	if len(input) == 0 {
		input = jsonutil.MustCanonicalValue(map[string]any{})
	}

	rootValidationErr := workflowAdditionalInputValidationError(
		entry.Schema,
		input,
	)

	var root map[string]json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(entry.Schema, &root); err == nil &&
		root != nil {
		var values map[string]json.RawMessage
		valuesPresent := jsonutil.DecodeCanonicalInto(input, &values) == nil &&
			values != nil
		workflowAdditionalInputFields(
			entry.Schema,
			root,
			values,
			valuesPresent,
			"",
			false,
			&output.Fields,
		)
	}

	sort.SliceStable(output.Fields, func(left, right int) bool {
		return output.Fields[left].Path < output.Fields[right].Path
	})

	for _, field := range output.Fields {
		switch field.State {
		case WorkflowAdditionalInputFieldStateMissing:
			output.Valid = false
			output.MissingFieldPaths = append(
				output.MissingFieldPaths,
				field.Path,
			)
		case WorkflowAdditionalInputFieldStateInvalid:
			output.Valid = false
			output.InvalidFieldPaths = append(
				output.InvalidFieldPaths,
				field.Path,
			)
		default:
		}
	}

	// Existing JSON Schema validation can report cross-field constraints that
	// have no safe narrower owner. Preserve that authoritative failure at the
	// RFC 6901 root pointer rather than guessing a field for frontend focus.
	if rootValidationErr != nil && output.Valid {
		output.Valid = false
		output.Fields = append(output.Fields, WorkflowAdditionalInputField{
			Path:    "",
			State:   WorkflowAdditionalInputFieldStateInvalid,
			Message: rootValidationErr.Error(),
		})
		output.InvalidFieldPaths = append(output.InvalidFieldPaths, "")
	}
	if output.Valid {
		return output, nil
	}

	for _, field := range output.Fields {
		if field.State != WorkflowAdditionalInputFieldStateMissing &&
			field.State != WorkflowAdditionalInputFieldStateInvalid {
			continue
		}
		output.FirstErrorPath = field.Path
		break
	}

	return output, workflowAdditionalInputDiagnostics(*output)
}

func workflowAdditionalInputFields(
	rootSchema jsonutil.CanonicalValue,
	schema map[string]json.RawMessage,
	values map[string]json.RawMessage,
	valuesPresent bool,
	path string,
	parentRequired bool,
	output *[]WorkflowAdditionalInputField,
) {
	var properties map[string]json.RawMessage
	if jsonutil.DecodeCanonicalInto(schema["properties"], &properties) != nil ||
		len(properties) == 0 {
		return
	}

	var requiredNames []string
	_ = jsonutil.DecodeCanonicalInto(schema["required"], &requiredNames)
	required := make(map[string]struct{}, len(requiredNames))
	for _, name := range requiredNames {
		required[name] = struct{}{}
	}

	names := make([]string, 0, len(properties))
	for name := range properties {
		names = append(names, name)
	}
	sort.Strings(names)

	for _, name := range names {
		fieldPath := jsonPointerChild(path, name)
		fieldSchema := properties[name]
		rawValue, present := values[name]
		_, isRequired := required[name]

		field := WorkflowAdditionalInputField{
			Path:     fieldPath,
			Required: isRequired,
			State:    WorkflowAdditionalInputFieldStateOmitted,
		}
		if defaultRaw, found := workflowSchemaDefault(fieldSchema); found {
			if value, err := jsonutil.CanonicalValueFrom(defaultRaw); err == nil {
				field.DefaultValue = value
			}
		}

		switch {
		case !valuesPresent || !present:
			if isRequired || parentRequired {
				field.State = WorkflowAdditionalInputFieldStateMissing
				field.Message = "A required value is missing."
			}
		default:
			if value, err := jsonutil.CanonicalValueFrom(rawValue); err == nil {
				field.Value = value
				if validationErr := workflowAdditionalInputFieldValidationError(
					rootSchema,
					fieldSchema,
					value,
				); validationErr != nil {
					field.State = WorkflowAdditionalInputFieldStateInvalid
					field.Message = validationErr.Error()
				} else {
					field.State = WorkflowAdditionalInputFieldStateValid
				}
			} else {
				field.State = WorkflowAdditionalInputFieldStateInvalid
				field.Message = err.Error()
			}
		}

		*output = append(*output, field)
		if !present || !valuesPresent {
			continue
		}

		var childSchema map[string]json.RawMessage
		var childValues map[string]json.RawMessage
		if jsonutil.DecodeCanonicalInto(fieldSchema, &childSchema) != nil ||
			childSchema == nil ||
			jsonutil.DecodeCanonicalInto(rawValue, &childValues) != nil ||
			childValues == nil {
			continue
		}
		workflowAdditionalInputFields(
			rootSchema,
			childSchema,
			childValues,
			true,
			fieldPath,
			isRequired,
			output,
		)
	}
}

func workflowSchemaDefault(
	raw json.RawMessage,
) (json.RawMessage, bool) {
	var schema map[string]json.RawMessage
	if jsonutil.DecodeCanonicalInto(raw, &schema) != nil || schema == nil {
		return nil, false
	}
	value, found := schema["default"]
	return value, found
}

func workflowAdditionalInputValidationError(
	schema jsonutil.CanonicalValue,
	value jsonutil.CanonicalValue,
) error {
	compiled, err := jsonutil.CompileJSONSchema([]byte(schema))
	if err != nil {
		return err
	}
	return jsonutil.ValidateJSONSchema(
		compiled,
		json.RawMessage(value),
		workflowPreparationInputMaximumBytes,
	)
}

func workflowAdditionalInputFieldValidationError(
	root jsonutil.CanonicalValue,
	field json.RawMessage,
	value jsonutil.CanonicalValue,
) error {
	var rootObject map[string]json.RawMessage
	if jsonutil.DecodeCanonicalInto(root, &rootObject) != nil ||
		rootObject == nil {
		return nil
	}

	wrapper := map[string]json.RawMessage{
		"$schema": json.RawMessage(
			`"https://json-schema.org/draft/2020-12/schema"`,
		),
		"allOf": json.RawMessage("[" + string(field) + "]"),
	}
	for _, key := range []string{"$defs", "definitions"} {
		if definition, found := rootObject[key]; found {
			wrapper[key] = definition
		}
	}

	raw, err := json.Marshal(wrapper)
	if err != nil {
		return nil
	}
	compiled, err := jsonutil.CompileJSONSchema(raw)
	if err != nil {
		// The root schema remains authoritative. Do not add a second failure
		// merely because a field projection cannot be compiled alone.
		return nil
	}
	return jsonutil.ValidateJSONSchema(
		compiled,
		json.RawMessage(value),
		workflowPreparationInputMaximumBytes,
	)
}

func workflowAdditionalInputDiagnostics(
	input WorkflowAdditionalInputPreparation,
) []WorkflowPreparationDiagnostic {
	output := make([]WorkflowPreparationDiagnostic, 0)
	for _, field := range input.Fields {
		if field.State != WorkflowAdditionalInputFieldStateMissing &&
			field.State != WorkflowAdditionalInputFieldStateInvalid {
			continue
		}
		code := "additional_input_invalid"
		if field.State == WorkflowAdditionalInputFieldStateMissing {
			code = "additional_input_missing"
		}
		output = append(output, WorkflowPreparationDiagnostic{
			Code:     code,
			Message:  field.Message,
			Severity: WorkflowPreparationSeverityError,
			Subject: &WorkflowPreparationSubject{
				InputPath: field.Path,
			},
		})
	}
	return output
}

func jsonPointerChild(parent, key string) string {
	var escaped strings.Builder
	for _, value := range key {
		switch value {
		case '~':
			escaped.WriteString("~0")
		case '/':
			escaped.WriteString("~1")
		default:
			escaped.WriteRune(value)
		}
	}
	return parent + "/" + escaped.String()
}
