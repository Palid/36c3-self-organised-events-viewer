import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { openFilters, searchText, setSearch } from "../../state/store";
import { CloseIcon, SearchIcon } from "../shared/icons";

export function PhoneBottomBar() {
	const bar = useRef<HTMLElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const [covered, setCovered] = useState(0);

	// The on-screen keyboard shrinks only the visual viewport, so the bar would stay behind it.
	useLayoutEffect(() => {
		const viewport = window.visualViewport;
		const shell = bar.current?.parentElement;
		if (!viewport || !shell) return;
		const onResize = () => {
			const typing = bar.current?.contains(document.activeElement);
			const visible = viewport.height * viewport.scale;
			setCovered(
				typing ? Math.max(0, Math.round(shell.clientHeight - visible)) : 0,
			);
		};
		viewport.addEventListener("resize", onResize);
		return () => viewport.removeEventListener("resize", onResize);
	}, []);

	useLayoutEffect(() => {
		const shell = bar.current?.parentElement;
		if (!bar.current || !shell) return;
		shell.style.setProperty("--covered", `${covered}px`);
		if (covered === 0) return;
		// The browser has moved the page up to show the field, which hides the first results.
		const bottom = bar.current.offsetTop + bar.current.offsetHeight;
		window.scrollTo(0, bottom - shell.clientHeight);
	}, [covered]);

	return (
		<search
			ref={bar}
			// biome-ignore lint/a11y/noRedundantRoles: browsers that do not know the element take the landmark from the role
			role="search"
			class="phone-bottom-bar"
		>
			<div class="phone-bottom-bar__search">
				<SearchIcon />
				<input
					ref={input}
					type="search"
					class="phone-bottom-bar__input"
					aria-label="Search sessions by title, speaker, room or topic"
					placeholder="Search sessions"
					value={searchText.value}
					onInput={(event) => setSearch(event.currentTarget.value)}
				/>
				{searchText.value !== "" && (
					<button
						type="button"
						class="phone-bottom-bar__clear hoverable"
						aria-label="Clear search"
						onClick={() => {
							// The button disappears with the text, which would drop focus to the page and close the on-screen keyboard.
							input.current?.focus();
							setSearch("");
						}}
					>
						<CloseIcon />
					</button>
				)}
			</div>
			<button
				type="button"
				class="phone-bottom-bar__filters button"
				onClick={openFilters}
			>
				Filters
			</button>
		</search>
	);
}
