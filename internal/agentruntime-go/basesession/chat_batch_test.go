package basesession

import "testing"

func TestAutomaticToolIsNotBlockedByEarlierManualTool(t *testing.T) {
	view := DriverView{
		ToolCalls: []DriverToolCallView{
			{
				ID:                "manual",
				OriginOperationID: "operation",
				Required:          true,
				State:             ToolCallStatePending,
			},
			{
				ID:                "automatic",
				OriginOperationID: "operation",
				Required:          true,
				Automatic:         true,
				State:             ToolCallStatePending,
			},
		},
	}
	got := inspectLocalToolBatch(view, "operation")
	if got.Action != localToolBatchActionExecute ||
		got.ToolCall != "automatic" || !got.Automatic {
		t.Fatalf("automatic work was blocked: %+v", got)
	}

	view.RequestedCallIDs = []ToolCallID{"manual"}
	got = inspectLocalToolBatch(view, "operation")
	if got.ToolCall != "manual" || got.Automatic {
		t.Fatalf("explicit execution did not take priority: %+v", got)
	}

	view.RequestedCallIDs = nil
	view.Controls.AutomaticTools = AutomationHold{
		Enabled: true,
		Scope:   AutomationHoldIndefinite,
	}
	got = inspectLocalToolBatch(view, "operation")
	if got.Action != localToolBatchActionWaiting {
		t.Fatalf("automation hold was ignored: %+v", got)
	}
}

func TestInvocationCollectionPoliciesSurviveConfigurationConversion(t *testing.T) {
	input := InvocationDefaults{
		CollectionPolicies: SessionCollectionPolicies{
			ToolSelections: CollectionPolicy{
				Mode: CollectionOverrideReplace,
			},
			MCP: CollectionPolicy{
				Removed: []string{"artifact:root:server"},
			},
		},
	}
	got := InvocationDefaultsFromConfiguration(
		SessionConfigurationFromInvocationDefaults(input),
	)
	if got.CollectionPolicies.ToolSelections.Mode != CollectionOverrideReplace {
		t.Fatal("empty tool replacement was lost")
	}
	if len(got.CollectionPolicies.MCP.Removed) != 1 ||
		got.CollectionPolicies.MCP.Removed[0] != "artifact:root:server" {
		t.Fatal("MCP removal policy was lost")
	}
}
