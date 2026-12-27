import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { searchText } from "../../state/store";

// When a visitor returns to the page, Chromium fills its first search field with the text of whichever one was first before, such as a filter's. It does so before pageshow.
// autocomplete="off" would prevent that, but Safari then empties the field on return, and Android keyboards stop suggesting words.
export function useSearchField(): RefObject<HTMLInputElement | null> {
	const input = useRef<HTMLInputElement>(null);
	useLayoutEffect(() => {
		const showOwnText = () => {
			if (input.current) input.current.value = searchText.value;
		};
		window.addEventListener("pageshow", showOwnText);
		return () => window.removeEventListener("pageshow", showOwnText);
	}, []);
	return input;
}
