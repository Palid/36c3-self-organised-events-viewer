import { dayLabels } from "../../core/days";
import { day, schedule, selectDay } from "../../state/store";

export function DayButtons() {
	return (
		<fieldset class="day-buttons" aria-label="Day">
			{schedule.value?.days.map((entry) => {
				const { label, short } = dayLabels(entry);
				return (
					<button
						key={entry.index}
						type="button"
						class="day-buttons__day toggle hoverable"
						aria-pressed={entry.index === day.value}
						onClick={() => selectDay(entry.index)}
					>
						<span class="day-buttons__label">{label}</span>
						<span class="day-buttons__date">{short}</span>
					</button>
				);
			})}
		</fieldset>
	);
}
