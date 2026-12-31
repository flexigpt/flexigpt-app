import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

const editorTheme = EditorView.theme(
	{
		'&': {
			height: '100%',
			backgroundColor: '#272822',
			color: '#f8f8f2',
			fontSize: '13px',
		},

		'.cm-content': {
			caretColor: '#f8f8f0',
			padding: '0.75rem 0',
			fontFamily: 'var(--font-mono, monospace)',
			lineHeight: '1.6',
		},

		'.cm-scroller': {
			overflow: 'auto',
			fontFamily: 'var(--font-mono, monospace)',
		},

		'.cm-gutters': {
			backgroundColor: '#272822',
			color: '#90908a',
			border: 'none',
		},

		'.cm-lineNumbers .cm-gutterElement': {
			padding: '0 10px 0 8px',
		},

		'.cm-activeLine, .cm-activeLineGutter': {
			backgroundColor: '#3e3d32',
			color: '#f8f8f2',
		},

		'&.cm-focused': {
			outline: 'none',
		},

		'.cm-cursor, .cm-dropCursor': {
			borderLeftColor: '#f8f8f0',
		},

		'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
			backgroundColor: '#49483e',
		},

		'.cm-matchingBracket': {
			backgroundColor: '#75715e',
			color: '#ffffff',
		},

		'.cm-source-highlight': {
			backgroundColor: '#5b513b',
			boxShadow: 'inset 3px 0 #e6db74',
		},
		'.cm-source-highlight-bar': {
			boxShadow: 'inset 3px 0 #e6db74',
		},

		'.cm-source-token-highlight': {
			backgroundColor: 'rgba(230, 219, 116, 0.28)',
			outline: '1px solid #e6db74',
			borderRadius: '2px',
		},

		'.cm-source-token-error': {
			backgroundColor: 'rgba(249, 38, 114, 0.28)',
			outline: '1px solid #f92672',
			borderRadius: '2px',
		},
		'.cm-source-error': {
			backgroundColor: '#582f38',
			boxShadow: 'inset 3px 0 #f92672',
		},

		'.cm-tooltip': {
			backgroundColor: '#3e3d32',
			border: '1px solid #75715e',
			color: '#f8f8f2',
		},
	},
	{ dark: true }
);

const tokenTheme = HighlightStyle.define([
	{ tag: tags.comment, color: '#75715e', fontStyle: 'italic' },
	{ tag: [tags.keyword, tags.operator, tags.tagName], color: '#f92672' },
	{ tag: [tags.string, tags.special(tags.string)], color: '#e6db74' },
	{ tag: [tags.number, tags.bool, tags.null, tags.atom], color: '#ae81ff' },
	{ tag: [tags.typeName, tags.className], color: '#66d9ef' },
	{ tag: [tags.function(tags.variableName), tags.propertyName], color: '#a6e22e' },
	{ tag: [tags.attributeName, tags.definition(tags.variableName)], color: '#fd971f' },
	{ tag: [tags.variableName, tags.content], color: '#f8f8f2' },
	{ tag: tags.invalid, color: '#ffffff', backgroundColor: '#f92672' },
]);

export const monokaiEditorTheme = [editorTheme, syntaxHighlighting(tokenTheme)];
