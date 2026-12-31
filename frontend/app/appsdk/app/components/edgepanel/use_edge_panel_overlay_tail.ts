import type { RefObject } from 'react';
import { useLayoutEffect, useState } from 'react';

function elementHeight(element: HTMLElement | null | undefined): number {
	return element ? Math.ceil(element.getBoundingClientRect().height) : 0;
}

/**
 * Return the bottom space that an overlapping bottom EdgePanel requires.
 *
 * A scrollable sheet can use this value as trailing padding. A canvas can use
 * it as bottom padding so the sleeve does not cover visual content or notices.
 * Normal docked chrome returns zero because it does not overlap the sheet.
 */
export function useBottomEdgePanelOverlayTail<T extends HTMLElement>(
	panelRef: RefObject<T | null>,
	refreshKey?: unknown
): number {
	const [tail, setTail] = useState(0);

	useLayoutEffect(() => {
		const panel = panelRef.current;
		const chrome = panel?.querySelector<HTMLElement>('[data-edge-panel-chrome]');
		const reveal = panel?.querySelector<HTMLElement>('[data-edge-panel-reveal]');
		const surface = panel?.querySelector<HTMLElement>('[data-edge-panel-surface]');

		if (typeof window === 'undefined' || !panel || panel.dataset.edgePanel !== 'bottom' || !chrome) {
			setTail(current => (current === 0 ? current : 0));
			return;
		}

		let live = true;
		let frame: number | undefined;

		const measure = () => {
			if (!live) {
				return;
			}

			const chromeOverlapsSheet = window.getComputedStyle(chrome).position === 'absolute';
			const bodyHeight = Math.max(elementHeight(reveal), elementHeight(surface));
			const next = chromeOverlapsSheet ? Math.max(elementHeight(chrome), bodyHeight) + 8 : 0;

			setTail(current => (current === next ? current : next));
		};

		const scheduleMeasure = () => {
			if (frame !== undefined) {
				return;
			}

			frame = window.requestAnimationFrame(() => {
				frame = undefined;
				measure();
			});
		};

		const observer =
			typeof ResizeObserver === 'undefined'
				? undefined
				: new ResizeObserver(() => {
						scheduleMeasure();
					});
		const onTransitionEnd = (event: TransitionEvent) => {
			if (event.target === reveal) {
				scheduleMeasure();
			}
		};

		observer?.observe(panel);
		observer?.observe(chrome);

		if (reveal) {
			observer?.observe(reveal);
			reveal.addEventListener('transitionend', onTransitionEnd);
		}

		if (surface) {
			observer?.observe(surface);
		}

		window.addEventListener('resize', scheduleMeasure);
		measure();

		return () => {
			live = false;
			observer?.disconnect();
			reveal?.removeEventListener('transitionend', onTransitionEnd);
			window.removeEventListener('resize', scheduleMeasure);

			if (frame !== undefined) {
				window.cancelAnimationFrame(frame);
			}
		};
	}, [panelRef, refreshKey]);

	return tail;
}
