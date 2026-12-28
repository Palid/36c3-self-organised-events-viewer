import type { ComponentChildren } from "preact";

interface IconProps {
	size: number;
	children: ComponentChildren;
}

function Icon({ size, children }: IconProps) {
	return (
		<svg
			class="icon"
			width={size}
			height={size}
			viewBox="0 0 24 24"
			aria-hidden="true"
		>
			{children}
		</svg>
	);
}

function LineIcon({ size, width, children }: IconProps & { width: number }) {
	return (
		<Icon size={size}>
			<g
				fill="none"
				stroke="currentColor"
				stroke-width={width}
				stroke-linecap="square"
			>
				{children}
			</g>
		</Icon>
	);
}

export function SearchIcon() {
	return (
		<LineIcon size={22} width={2.2}>
			<circle cx="10.5" cy="10.5" r="6.5" />
			<path d="M15.5 15.5L21 21" />
		</LineIcon>
	);
}

export function ChevronIcon() {
	return (
		<LineIcon size={18} width={2.4}>
			<path d="M6 9.5l6 6 6-6" />
		</LineIcon>
	);
}

export function ArrowIcon() {
	return (
		<LineIcon size={22} width={2.4}>
			<path d="M6 18L18 6M8.5 6H18v9.5" />
		</LineIcon>
	);
}

export function SortIcon({ descending }: { descending: boolean }) {
	return (
		<LineIcon size={14} width={1.8}>
			{descending ? (
				<path d="M8 18L12 22L16 18M12 2V22" />
			) : (
				<path d="M8 6L12 2L16 6M12 2V22" />
			)}
		</LineIcon>
	);
}

export function OverlapIcon() {
	return (
		<Icon size={18}>
			<path
				d="M3 3h12v12H3zM9 9h12v12H9z"
				fill="none"
				stroke="currentColor"
				stroke-width="2.2"
			/>
			<path d="M9 9h6v6H9z" fill="currentColor" />
		</Icon>
	);
}

export function CloseIcon() {
	return (
		<LineIcon size={24} width={2.4}>
			<path d="M6 6l12 12M18 6L6 18" />
		</LineIcon>
	);
}

export function BackIcon() {
	return (
		<LineIcon size={22} width={2.4}>
			<path d="M15 5l-7 7 7 7" />
		</LineIcon>
	);
}

export function ThemeIcon() {
	return (
		<Icon size={24}>
			<circle
				cx="12"
				cy="12"
				r="9"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
			/>
			<path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
		</Icon>
	);
}

export function NoRecordingIcon() {
	return (
		<LineIcon size={18} width={1.8}>
			<path d="M3 7h11v10H3zM14 11l6-3v8l-6-3M3 3l18 18" />
		</LineIcon>
	);
}

export function StarIcon({ filled }: { filled: boolean }) {
	return (
		<Icon size={24}>
			<path
				d="M12 2.8l2.75 5.9 6.45.8-4.75 4.4 1.25 6.4L12 17.1l-5.7 3.2 1.25-6.4L2.8 9.5l6.45-.8z"
				fill={filled ? "currentColor" : "none"}
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linejoin="round"
			/>
		</Icon>
	);
}
