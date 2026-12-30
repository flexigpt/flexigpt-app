Produce a valid Excalidraw JSON document.

The root object must contain type set to excalidraw and an elements array.
Each element must have a unique stable string id and a supported type.
Each element must include numeric x, y, width and height.

Use rectangles, diamonds, ellipses, lines, arrows, and text.
Specify coordinates and sizes so that labels do not overlap.
Use valid point arrays for lines and arrows.
Use separate text elements where appropriate.

Do not include files, images, embedded resources, SVG, appState,
seed, versionNonce, updated, or other editor bookkeeping fields.
Preserve stable IDs for existing semantic elements.
