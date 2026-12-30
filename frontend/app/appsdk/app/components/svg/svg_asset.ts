import DOMPurify from 'dompurify';

export type SvgTheme = 'light' | 'dark';

export interface SvgAsset {
	markup: string;
	width: number;
	height: number;
	theme: SvgTheme;
}

const MAX_SVG_CHARACTERS = 8_000_000;
const MAX_SVG_ELEMENTS = 50_000;
const MAX_DIMENSION = 100_000;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const SAFE_CSS_PROPERTIES = new Set([
	'color',
	'fill',
	'fill-opacity',
	'fill-rule',
	'stroke',
	'stroke-width',
	'stroke-linecap',
	'stroke-linejoin',
	'stroke-dasharray',
	'stroke-dashoffset',
	'stroke-opacity',
	'opacity',
	'font',
	'font-family',
	'font-style',
	'font-size',
	'font-weight',
	'text-anchor',
	'text-decoration',
	'dominant-baseline',
	'alignment-baseline',
	'white-space',
	'letter-spacing',
	'visibility',
	'display',
	'paint-order',
	'marker-start',
	'marker-mid',
	'marker-end',
	'clip-path',
	'transform',
	'transform-origin',
	'vector-effect',
	'shape-rendering',
	'text-rendering',
	'stop-color',
	'stop-opacity',
]);

function safeCssValue(value: string): boolean {
	const withoutFragments = value.replaceAll(/url\(\s*["']?#[a-zA-Z0-9_.:-]+["']?\s*\)/gi, '');

	return !/(?:url\s*\(|@import|expression\s*\(|javascript:|data:|\\|var\s*\()/i.test(withoutFragments);
}

function cleanDeclarations(style: CSSStyleDeclaration): string {
	const output: string[] = [];

	for (let index = 0; index < style.length; index += 1) {
		const name = style.item(index);
		const value = style.getPropertyValue(name);

		if (!SAFE_CSS_PROPERTIES.has(name) || !safeCssValue(value)) {
			continue;
		}

		output.push(`${name}:${value}`);
	}

	return output.join(';');
}

function cleanStyleSheet(source: string): string {
	if (
		typeof CSSStyleSheet === 'undefined' ||
		typeof CSSStyleSheet.prototype.replaceSync !== 'function' ||
		/@import|@font-face|\\/.test(source)
	) {
		return '';
	}

	try {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(source);

		const output: string[] = [];

		for (const rule of sheet.cssRules) {
			if (!(rule instanceof CSSStyleRule)) {
				continue;
			}

			const declarations = cleanDeclarations(rule.style);

			if (declarations && !/[{}<>]/.test(rule.selectorText)) {
				output.push(`${rule.selectorText}{${declarations}}`);
			}
		}

		return output.join('\n');
	} catch {
		return '';
	}
}

function dimension(value: string | null): number | undefined {
	if (!value || !/^(?:\d+\.?\d*|\.\d+)(?:px|pt)?$/.test(value.trim())) {
		return undefined;
	}

	const number = Number(value);

	return number > 0 && Number.isFinite(number) ? number : undefined;
}

function parseDocument(markup: string): SVGSVGElement {
	if (!markup.trim() || markup.length > MAX_SVG_CHARACTERS) {
		throw new Error('The renderer returned empty or oversized SVG content.');
	}

	if (/<!ENTITY/i.test(markup) || /<!DOCTYPE[^>]*\[/i.test(markup)) {
		throw new Error('SVG entity declarations are not supported.');
	}

	const source = markup.replace(/<\?xml[^>]*\?>/i, '').replace(/<!DOCTYPE[^>]*>/i, '');

	const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');

	if (
		parsed.querySelector('parsererror') ||
		parsed.documentElement.localName !== 'svg' ||
		parsed.documentElement.namespaceURI !== SVG_NAMESPACE
	) {
		throw new Error('The renderer returned invalid SVG.');
	}

	return parsed.documentElement as unknown as SVGSVGElement;
}

export function svgBackground(theme: SvgTheme): string {
	return theme === 'dark' ? '#1e2127' : '#ffffff';
}

/**
 * Prepare SVG for isolated display and standalone export.
 *
 * No external assets, executable content or HTML foreign objects are
 * retained. Renderers must generate actual SVG text labels.
 */
export function prepareSvgAsset(markup: string, theme: SvgTheme): SvgAsset {
	const root = parseDocument(markup);

	if (root.querySelectorAll('*').length > MAX_SVG_ELEMENTS) {
		throw new Error('The diagram exceeds the SVG element limit.');
	}

	DOMPurify.sanitize(root, {
		IN_PLACE: true,
		USE_PROFILES: { svg: true, svgFilters: true },
		ALLOW_DATA_ATTR: true,
		FORBID_TAGS: [
			'script',
			'foreignObject',
			'foreignobject',
			'iframe',
			'object',
			'embed',
			'image',
			'feImage',
			'feimage',
			'animate',
			'animateMotion',
			'animateTransform',
			'set',
		],
	});

	for (const element of [root, ...root.querySelectorAll('*')]) {
		if (element.namespaceURI !== SVG_NAMESPACE) {
			element.remove();
			continue;
		}

		if (element.localName === 'style') {
			element.textContent = cleanStyleSheet(element.textContent ?? '');
			continue;
		}

		// Removing an attribute changes the live NamedNodeMap.
		const attributes = [...element.attributes];

		for (const attribute of attributes) {
			const name = attribute.localName.toLowerCase();
			const value = attribute.value.trim();

			if (
				name.startsWith('on') ||
				name === 'src' ||
				name === 'base' ||
				name === 'target' ||
				name === 'tabindex' ||
				name === 'download'
			) {
				element.removeAttributeNode(attribute);
				continue;
			}

			if (name === 'href') {
				if (element.localName === 'a' || !/^#[a-zA-Z0-9_.:-]+$/.test(value)) {
					element.removeAttributeNode(attribute);
				}
				continue;
			}

			if (name === 'style') {
				const style = (element as SVGElement).style;
				const clean = cleanDeclarations(style);

				if (clean) {
					element.setAttribute('style', clean);
				} else {
					element.removeAttribute('style');
				}

				continue;
			}

			if (/url\s*\(/i.test(value) && !safeCssValue(value)) {
				element.removeAttributeNode(attribute);
			}
		}
	}

	const box = root
		.getAttribute('viewBox')
		?.trim()
		.split(/[\s,]+/)
		.map(Number);

	const validBox =
		box?.length === 4 &&
		box.every(b => {
			return Number.isFinite(b);
		}) &&
		box[2] > 0 &&
		box[3] > 0;

	const width = validBox && box ? box[2] : (dimension(root.getAttribute('width')) ?? 800);
	const height = validBox && box ? box[3] : (dimension(root.getAttribute('height')) ?? 600);

	if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
		throw new Error('The rendered diagram dimensions are too large.');
	}

	if (!validBox) {
		root.setAttribute('viewBox', `0 0 ${width} ${height}`);
	}

	root.setAttribute('xmlns', SVG_NAMESPACE);
	root.setAttribute('width', String(width));
	root.setAttribute('height', String(height));
	root.setAttribute('preserveAspectRatio', 'xMidYMid meet');

	root.style.display = 'block';
	root.style.maxWidth = 'none';
	root.style.maxHeight = 'none';

	return {
		markup: new XMLSerializer().serializeToString(root),
		width,
		height,
		theme,
	};
}

export function svgForDownload(asset: SvgAsset): string {
	const root = parseDocument(asset.markup);
	const box = root
		.getAttribute('viewBox')
		?.split(/[\s,]+/)
		.map(Number);
	const background = root.ownerDocument.createElementNS(SVG_NAMESPACE, 'rect');

	background.setAttribute('x', String(box?.[0] ?? 0));
	background.setAttribute('y', String(box?.[1] ?? 0));
	background.setAttribute('width', String(asset.width));
	background.setAttribute('height', String(asset.height));
	background.setAttribute('fill', svgBackground(asset.theme));

	root.prepend(background);

	return new XMLSerializer().serializeToString(root);
}
