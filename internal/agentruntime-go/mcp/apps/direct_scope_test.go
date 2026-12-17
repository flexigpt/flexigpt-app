package apps

import (
	"testing"

	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
)

func TestOnlyAppOnlyToolsRequireExistingAppScope(t *testing.T) {
	tests := []struct {
		name string
		info *mcpServer.MCPToolAppInfo
		want bool
	}{
		{name: "ordinary"},
		{
			name: "opens App",
			info: &mcpServer.MCPToolAppInfo{
				ResourceURI: "ui://example",
				Visibility:  []string{VisibilityModel, VisibilityApp},
			},
		},
		{
			name: "App only",
			info: &mcpServer.MCPToolAppInfo{
				Visibility: []string{VisibilityApp},
			},
			want: true,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := ToolRequiresAppScope(test.info); got != test.want {
				t.Fatalf("got %v, want %v", got, test.want)
			}
		})
	}
}
