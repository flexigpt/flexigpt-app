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
	defaults := SessionDefaults{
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

	if err := validateDefaults(defaults); err != nil {
		t.Fatalf("validateDefaults: %v", err)
	}
}

func TestValidateDefaultsRejectsActiveSkillOutsideEnabledSelection(
	t *testing.T,
) {
	t.Parallel()

	err := validateDefaults(SessionDefaults{
		Skills: []basesession.ArtifactSelection{{
			RootID:     "root",
			ArtifactID: "enabled",
		}},
		ActiveSkills: []basesession.ArtifactSelection{{
			RootID:     "root",
			ArtifactID: "not-enabled",
		}},
	})
	if err == nil {
		t.Fatal("validateDefaults accepted an active Skill outside enabled Skills")
	}
}
