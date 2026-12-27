import type { ReactNode } from 'react';
import { memo } from 'react';

const TEXT_CHUNK_CHARACTERS = 8192;

export interface PlainMessageTextProps {
	text: string;
	align?: string;
}

const TextChunk = memo(function TextChunk({ value }: { value: string }) {
	return <span>{value}</span>;
});

/**
 * Stable chunk boundaries permit append-only updates to reuse existing
 * text nodes.
 */
export const PlainMessageText = memo(function PlainMessageText({ text, align = '' }: PlainMessageTextProps) {
	const chunks: ReactNode[] = [];

	for (let start = 0; start < text.length;) {
		let end = Math.min(text.length, start + TEXT_CHUNK_CHARACTERS);

		const last = text.charCodeAt(end - 1);
		const next = text.charCodeAt(end);

		/*
		 * Never split a UTF-16 surrogate pair.
		 */
		if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
			end -= 1;
		}

		chunks.push(<TextChunk key={start} value={text.slice(start, end)} />);

		start = end;
	}

	return (
		<div
			className={`${align} whitespace-pre-wrap`}
			style={{
				overflowWrap: 'anywhere',
				lineHeight: 1.5,
				fontSize: 14,
			}}
		>
			{chunks}
		</div>
	);
});
