package sessionruntime

import (
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// Collection policies affect inherited contributions. Explicit configuration
// overrides are applied afterward.
func applyInheritedCollectionPolicies(
	plan *operationPlan,
	policies basesession.SessionCollectionPolicies,
) {
	instructions := plan.instructions[:0]
	for _, value := range plan.instructions {
		if collectionPolicyExcludes(policies.SystemInstructions, value.key) {
			continue
		}
		if value.item.Selected != nil &&
			collectionPolicyExcludes(
				policies.InstructionArtifacts,
				value.item.Selected.CanonicalKey(),
			) {
			continue
		}
		instructions = append(instructions, value)
	}
	plan.instructions = instructions

	tools := plan.tools[:0]
	for _, value := range plan.tools {
		if !collectionPolicyExcludes(policies.ToolSelections, value.key) {
			tools = append(tools, value)
		}
	}
	plan.tools = tools

	skills := plan.skills[:0]
	enabled := make(map[string]struct{}, len(plan.skills))
	for _, value := range plan.skills {
		if collectionPolicyExcludes(policies.Skills, value.key) {
			continue
		}
		skills = append(skills, value)
		enabled[value.key] = struct{}{}
	}
	plan.skills = skills

	for key := range plan.activeSkills {
		_, retained := enabled[key]
		if !retained || collectionPolicyExcludes(policies.ActiveSkills, key) {
			delete(plan.activeSkills, key)
			delete(plan.activeSkillSelections, key)
		}
	}

	servers := plan.mcp[:0]
	for _, value := range plan.mcp {
		if collectionPolicyExcludes(policies.MCP, value.CanonicalKey()) {
			continue
		}
		servers = append(servers, value)
	}
	plan.mcp = servers
}

func collectionPolicyExcludes(
	policy basesession.CollectionPolicy,
	key string,
) bool {
	return policy.Mode == basesession.CollectionOverrideReplace ||
		slices.Contains(policy.Removed, key)
}
