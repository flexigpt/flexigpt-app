package mcpruntime

import (
	"errors"
	"net/url"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpApps "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/apps"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	"github.com/flexigpt/flexigpt-app/internal/mcppolicy"
)

func ToolAvailableForModel(tool mcpServer.MCPToolCapability) bool {
	return tool.Enabled &&
		tool.TaskSupport != mcpServer.MCPTaskSupportRequired &&
		mcpApps.ToolVisibleToModel(tool.App)
}

// ToolAvailableForDirectTool checks the direct Tool boundary. Direct user and
// automation invocations do not require provider-model visibility, but they
// cannot use an MCP App-scoped Tool because they have no App instance or view.
func ToolAvailableForDirectTool(tool mcpServer.MCPToolCapability) bool {
	return tool.Enabled &&
		tool.TaskSupport != mcpServer.MCPTaskSupportRequired &&
		!mcpApps.ToolRequiresAppScope(tool.App)
}

func MCPServerDisplayLabel(
	status *mcpServer.MCPServerRuntimeSnapshot,
) string {
	if status != nil &&
		status.ServerInfo != nil &&
		strings.TrimSpace(status.ServerInfo.Name) != "" {
		return strings.TrimSpace(status.ServerInfo.Name)
	}
	return "MCP server"
}

// ConstrainToolSelection permits only source selections that preserve or
// tighten the currently discovered server policy.
func ConstrainToolSelection(
	tool mcpServer.MCPToolCapability,
	selection basesession.MCPToolSelection,
) (mcpServer.MCPToolCapability, error) {
	output := tool

	if selection.ApprovalRule != nil {
		rule, err := normalizedApprovalRule(*selection.ApprovalRule)
		if err != nil {
			return mcpServer.MCPToolCapability{}, err
		}
		if mcppolicy.ApprovalRuleRank(rule) <
			mcppolicy.ApprovalRuleRank(
				mcppolicy.NormalizedApprovalRule(tool.ApprovalRule),
			) {
			return mcpServer.MCPToolCapability{}, errors.New(
				"mcp approval override weakens the effective server policy",
			)
		}
		output.ApprovalRule = rule
	}

	if selection.ExecutionMode != nil {
		mode, err := normalizedExecutionMode(*selection.ExecutionMode)
		if err != nil {
			return mcpServer.MCPToolCapability{}, err
		}
		if mcppolicy.ExecutionModeRank(mode) <
			mcppolicy.ExecutionModeRank(
				mcppolicy.NormalizedExecutionMode(tool.ExecutionMode),
			) {
			return mcpServer.MCPToolCapability{}, errors.New(
				"mcp execution override weakens the effective server policy",
			)
		}
		output.ExecutionMode = mode
	}
	return output, nil
}

func ResolveResourceTemplateURI(
	template string,
	arguments map[string]string,
) (string, error) {
	parsed, err := url.Parse(template)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return "", errors.New("mcp resource template must be an absolute uri")
	}
	for name, value := range arguments {
		template = strings.ReplaceAll(
			template,
			"{"+name+"}",
			url.PathEscape(value),
		)
	}
	if strings.Contains(template, "{") || strings.Contains(template, "}") {
		return "", errors.New("mcp resource template arguments are incomplete")
	}
	return template, nil
}

func normalizedApprovalRule(
	value string,
) (mcppolicy.MCPApprovalRule, error) {
	if strings.TrimSpace(value) != value {
		return "", errors.New("mcp approval override is not normalized")
	}
	switch rule := mcppolicy.MCPApprovalRule(value); rule {
	case mcppolicy.MCPApprovalRuleAllow,
		mcppolicy.MCPApprovalRuleAsk,
		mcppolicy.MCPApprovalRuleDeny:
		return rule, nil
	default:
		return "", errors.New("unsupported mcp approval override")
	}
}

func normalizedExecutionMode(
	value string,
) (mcppolicy.MCPExecutionMode, error) {
	if strings.TrimSpace(value) != value {
		return "", errors.New("mcp execution override is not normalized")
	}
	switch mode := mcppolicy.MCPExecutionMode(value); mode {
	case mcppolicy.MCPExecutionModeAuto,
		mcppolicy.MCPExecutionModeManual:
		return mode, nil
	default:
		return "", errors.New("unsupported mcp execution override")
	}
}
