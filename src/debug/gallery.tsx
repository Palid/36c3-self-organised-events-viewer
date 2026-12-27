import { SCENARIOS } from "./scenarios";

export function Gallery() {
	document.title = "States";
	return (
		<main class="gallery">
			<h1 class="gallery__title display">States</h1>
			<p>
				These are the states of the app that have no design. Each link opens the
				app in one of them, with sample sessions and a stopped clock. Use your
				browser’s Back button to return here.
			</p>
			<p>
				Narrow the window, or open a link on a phone, to see the phone layout.
				Opening a state resets your filters on this site. Buttons that load the
				schedule again really ask the server, so they can replace the sample
				with the live schedule.
			</p>
			<ul class="gallery__list">
				{SCENARIOS.map((scenario) => (
					<li class="gallery__item" key={scenario.name}>
						<h2 class="gallery__name">
							<a href={`/?debug=${scenario.name}`}>{scenario.title}</a>
						</h2>
						<p>
							<strong>When:</strong> {scenario.when}
						</p>
						<p>
							<strong>Look for:</strong> {scenario.look}
						</p>
					</li>
				))}
			</ul>
		</main>
	);
}
