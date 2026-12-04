package workflowsession

import (
	"testing"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

func TestValidateDefaultsAcceptsSelectedMCPToolConstraints(
	t *testing.T,
) {
	t.Parallel()

	approval := "ask"
	execution := "manual"
	defaults := basesession.InvocationDefaults{
		Skills: []basesession.ArtifactSelection{{
			RootID:     "root",
			ArtifactID: "skill",
		}},
		ActiveSkills: []basesession.ArtifactSelection{{
			RootID:     "root",
			ArtifactID: "skill",
		}},
		MCP: []basesession.MCPServerSelection{{
			Server: basesession.ArtifactSelection{
				RootID:     "root",
				ArtifactID: "mcp",
			},
			ToolExposure: basesession.MCPToolExposureSelected,
			SelectedTools: []basesession.MCPToolSelection{{
				ToolName:       "lookup",
				ExpectedDigest: "sha256:test",
				ApprovalRule:   &approval,
				ExecutionMode:  &execution,
			}},
		}},
	}

	if err := basesession.ValidateInvocationDefaults(defaults); err != nil {
		t.Fatalf("validateDefaults: %v", err)
	}
}
