Produce valid uncompressed Draw.io XML.

Use either one mxGraphModel document or an mxfile that contains one or more
diagram pages. Preserve stable page IDs and cell IDs when editing source.

Use native Draw.io styles, built-in shapes and stencils, groups, containers,
swimlanes, edge labels, ports, routed edges, and HTML labels when useful.
Use data URI images when an image is required.

Each graph model must contain root cells id="0" and id="1".
Vertices and edges must have unique IDs and valid mxGeometry elements.

Keep source readable. Prefer one major cell declaration per line when possible.
Escape XML attribute values correctly.

Do not use scripts, event handlers, JavaScript URLs, or executable content.
Do not depend on external scripts or remote stencil libraries.
Keep custom stencil definitions inside the submitted source when they are needed.
