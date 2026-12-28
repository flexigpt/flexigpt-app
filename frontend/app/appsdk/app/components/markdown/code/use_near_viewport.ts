import { useEffect, useRef, useState } from 'react';

/**
 * Activate expensive presentation once the source approaches the
 * viewport. Activation remains sticky until the host is unmounted.
 */
export function useNearViewport<T extends HTMLElement = HTMLDivElement>(enabled: boolean, rootMargin = '800px 0px') {
	const elementRef = useRef<T | null>(null);
	const [activated, setActivated] = useState(false);

	useEffect(() => {
		if (!enabled || activated) {
			return;
		}

		const element = elementRef.current;

		if (!element) {
			return;
		}

		if (typeof IntersectionObserver === 'undefined') {
			const frame = window.requestAnimationFrame(() => {
				setActivated(true);
			});

			return () => {
				window.cancelAnimationFrame(frame);
			};
		}

		let active = true;

		const observer = new IntersectionObserver(
			entries => {
				if (active && entries.some(entry => entry.isIntersecting)) {
					observer.disconnect();
					setActivated(true);
				}
			},
			{ rootMargin }
		);

		observer.observe(element);

		return () => {
			active = false;
			observer.disconnect();
		};
	}, [activated, enabled, rootMargin]);

	return {
		elementRef,
		activated,
	};
}
