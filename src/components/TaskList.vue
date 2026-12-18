<template>
	<div
		ref="listEl"
		class="task__calendar-list"
	>
		<!--
			Календарь сверху всегда (просьба пользователя 14.11.2026, отдельного
			календаря больше нет), под ним 100 ближайших невыполненных задач и группа
			«Выполнено». Клик по дню с точкой прокручивает список к первой задаче
			этого дня (просьба пользователя 04.12.2026: свитча «Календарь в списке» и
			режима дня больше нет).
		-->
		<TaskCalendar
			:plugin="props.plugin"
			@select="handleSelectDay"
		/>

		<div
			v-if="isLoading"
			class="task__calendar-list-loading"
		>
			Загрузка...
		</div>

		<!-- Невыполненных нет - «Задач нет» («Выполнено» под ней, если есть). -->
		<div
			v-else-if="openTasks.length === 0"
			class="task__calendar-list-empty"
		>
			Задач нет
		</div>

		<!--
			Карточки разделами (`sections`): сначала задачи без заголовка - 100
			ближайших невыполненных (`openTasks`), под ними группа «Выполнено»
			(просьба пользователя 14.11.2026: из прежних групп вернули только её).

			«Выполнено» сворачивается: заголовок - кнопка со стрелкой, число задач
			видно и у свёрнутой. Карточки свёрнутой группы остаются в разметке - иначе
			плавно схлопывать было бы нечего, - но недоступны: inert убирает их из
			фокуса и клика. У развёрнутой атрибута нет вовсе (undefined, а не false):
			там, где у элемента нет свойства inert, Vue написал бы inert="false", а
			атрибут работает при любом значении.
		-->
		<section
			v-for="section in sections"
			:key="section.id"
			:class="['task__calendar-list-section', `--is-${section.id}`, section.collapsed && '--is-collapsed']"
		>
			<h2
				v-if="section.title"
				class="task__calendar-group-heading"
			>
				<button
					class="task__calendar-group-toggle task__calendar-default-button"
					type="button"
					:aria-expanded="!section.collapsed"
					@click="handleToggleDone"
				>
					<svg class="task__calendar-group-arrow" xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 1024 1024"><!-- Icon from Element Plus by Element Plus - https://github.com/element-plus/element-plus-icons/blob/main/packages/svg/package.json --><path fill="currentColor" d="M104.7 338.8a64 64 0 0 1 90.5 0L512 655.6l316.8-316.8a64 64 0 0 1 90.5 90.4l-362 362.1a64 64 0 0 1-90.5 0l-362.1-362a64 64 0 0 1 0-90.5"/></svg>

					<span class="task__calendar-group-title">{{ section.title }}</span>

					<span class="task__calendar-group-count">{{ section.count }}</span>
				</button>

				<!--
					Подчёркивание - отдельный элемент, а не рамка кнопки (просьба
					пользователя 14.11.2026): скругление кнопки загибало линию по краям.
				-->
				<span
					class="task__calendar-group-line"
					aria-hidden="true"
				/>
			</h2>

			<div
				class="task__calendar-list-section-body"
				:inert="section.collapsed || undefined"
			>
				<!--
					--i - номер карточки в разделе: при разворачивании «Выполнено»
					карточки появляются по очереди, с задержкой по номеру. data-date -
					день показа: по нему клик в календаре находит карточку.
				-->
				<div class="task__calendar-list-cards">
					<article
						v-for="(task, i) in section.tasks"
						:key="task.path"
						:class="['tasks__item', modifierOf(task), isHighlighted(section.id, task) && '--is-highlighted']"
						:style="{ '--i': i }"
						:data-date="showDate(task) ?? undefined"
					>
						<header class="tasks__item-header">
							<span class="tasks__item-date">
								{{ cardDate(showDate(task)) }}
							</span>

							<button
								class="task__calendar-default-button tasks__item-edit-button"
								aria-label="Редактировать задачу"
								@click="handleClickEdit(task)"
							>
								<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 1024 1024"><!-- Icon from Element Plus by Element Plus - https://github.com/element-plus/element-plus-icons/blob/main/packages/svg/package.json --><path fill="currentColor" d="m199 672.6l194 112l224-388l-193.9-112l-224 388.1zm-23.8 60.2L208 881.1l145-45.7zM455 229.2l194 112l56.7-98l-194-112zM104.3 708.8l384-665l304.8 176l-384 665h.1l-248.4 78.3zm384 254.3v-64h448v64z"/></svg>
							</button>
						</header>

						<TaskBody
							:app="props.plugin.app"
							:markdown="bodyOf(task)"
							:source-path="task.path"
							@toggle-checkbox="handleToggle(task, $event)"
						/>
					</article>
				</div>
			</div>
		</section>

		<!--
			Кнопки внизу вкладки - одной полосой, прилипшей к низу прокрутки: слева
			«Наверх» (просьба пользователя 10.12.2026), справа новая задача.
		-->
		<div class="task__calendar-list-actions">
			<!-- Наверх: прокручивает вкладку к самому началу, к календарю. -->
			<button
				class="task__calendar-default-button task__calendar-scroll-top"
				type="button"
				aria-label="Наверх"
				@click="handleScrollTop"
			>
				<!-- Своя стрелка: толщина линий - как у плюса соседней кнопки. -->
				<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 1024 1024"><path fill="none" stroke="currentColor" stroke-width="128" stroke-linecap="round" stroke-linejoin="round" d="M512 864V160M224 448l288-288 288 288"/></svg>
			</button>

			<!--
				Новая задача (просьба пользователя 14.11.2026, вместо окна с полями):
				внизу списка прилипшая кнопка с плюсом, она создаёт файл с пустыми
				свойствами и открывает его для ручного заполнения.
			-->
			<button
				class="task__calendar-default-button task__calendar-create-open"
				type="button"
				aria-label="Новая задача"
				@click="handleCreate"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 1024 1024"><!-- Icon from Element Plus by Element Plus - https://github.com/element-plus/element-plus-icons/blob/main/packages/svg/package.json --><path fill="currentColor" d="M480 480V128a32 32 0 0 1 64 0v352h352a32 32 0 1 1 0 64H544v352a32 32 0 1 1-64 0V544H128a32 32 0 0 1 0-64z"/></svg>
			</button>
		</div>
	</div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, computed } from 'vue';
import type TaskCalendarPlugin from '../TaskCalendarPlugin';
import { Notice, moment } from 'obsidian';
import TaskBody from './TaskBody.vue';
import TaskCalendar from './TaskCalendar.vue';
import { vibrate } from '../haptics';
import {
	compareByDone,
	compareOverdueFirst,
	DATE_FORMAT,
	isOverdue,
	showDate,
	Task,
} from '../taskFormat';

const props = defineProps<{
	plugin: TaskCalendarPlugin;
}>();

const taskMap = props.plugin.taskMap;

/** Все задачи хранилища из карты. */
const tasks = shallowRef<Task[]>([]);
const isLoading = ref(false);
/**
 * Сегодняшний день. Не константа: список держат открытым сутками, и через
 * полночь «Сегодня» иначе осталось бы вчерашним. Обновляется на каждом изменении
 * карты - события хранилища и так идут постоянно.
 */
const todayStr = ref(moment().format(DATE_FORMAT));

/** Сколько невыполненных задач показывает список. */
const LIST_LIMIT = 100;

/**
 * Невыполненные задачи: просроченные первыми, дальше по `Дата` и `Время`, раньше
 * выше - сверху ближайшие; не больше `LIST_LIMIT` (просьба пользователя
 * 14.11.2026). Выполненные - не здесь, а в группе «Выполнено» под ними
 * (`doneTasks`).
 */
const openTasks = computed<Task[]>(() =>
	tasks.value
		.filter((task) => task.doneDate === null)
		.sort(compareOverdueFirst(todayStr.value))
		.slice(0, LIST_LIMIT)
);

/** Корень списка: в нём клик по дню календаря ищет карточку. */
const listEl = ref<HTMLElement | null>(null);

/** Прокрутка плавная; без анимации, если система просит меньше движения. */
const scrollBehavior = (): ScrollBehavior =>
	window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/**
 * Клик по дню с точкой в календаре: прокрутить к первой невыполненной задаче
 * этого дня (просьба пользователя 04.12.2026). Карточки нет (день за пределом
 * 100 ближайших) - ничего не происходит. Без анимации, если система просит
 * меньше движения.
 */
const handleSelectDay = (date: string): void => {
	const card = listEl.value?.querySelector<HTMLElement>(
		`.task__calendar-list-section.--is-tasks .tasks__item[data-date="${date}"]`
	);
	if (!card) return;

	card.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });

	highlight(date);
};

/**
 * Кнопка «Наверх» (просьба пользователя 10.12.2026): прокрутить вкладку к самому
 * началу, к календарю. Прокручивается тело вкладки Obsidian `.view-content` - в
 * нём `VueView` монтирует список; не нашлось - ничего.
 */
const handleScrollTop = (): void => {
	listEl.value?.closest('.view-content')?.scrollTo({ top: 0, behavior: scrollBehavior() });
};

/**
 * Сколько держится зелёная подсветка карточек дня после клика в календаре:
 * минута (просьба пользователя 07.12.2026, сначала было 2 секунды).
 */
const HIGHLIGHT_MS = 60_000;

/** День, карточки которого подсвечены после клика в календаре; null - подсветки нет. */
const highlightedDate = ref<string | null>(null);
let highlightTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Подсветить зелёным карточки дня, к которому прокрутили (просьба пользователя
 * 07.12.2026), и погасить через `HIGHLIGHT_MS`. Новый клик переносит подсветку на
 * свой день и отсчитывает время заново.
 */
const highlight = (date: string): void => {
	if (highlightTimer !== null) clearTimeout(highlightTimer);

	highlightedDate.value = date;
	highlightTimer = setTimeout(() => {
		highlightedDate.value = null;
		highlightTimer = null;
	}, HIGHLIGHT_MS);
};

/** Подсвечена ли карточка: только невыполненные, «Выполнено» прокрутка не касается. */
const isHighlighted = (sectionId: string, task: Task): boolean =>
	sectionId === 'tasks' && highlightedDate.value !== null && showDate(task) === highlightedDate.value;

/**
 * Сколько карточек видно в «Выполнено» (просьба пользователя 14.11.2026): только
 * что выполненные. Число в заголовке - все выполненные задачи, любой давности
 * (решение пользователя 13.11.2026).
 */
const DONE_SHOWN = 20;

/** Все выполненные, только что выполненные сверху (`compareByDone`). */
const doneTasks = computed<Task[]>(() =>
	tasks.value.filter((task) => task.doneDate !== null).sort(compareByDone)
);

/**
 * Группа «Выполнено» свёрнута. Хранится в настройках плагина, чтобы пережить
 * перезапуск; настройки Vue не отслеживает, поэтому здесь своя реактивная копия.
 */
const doneCollapsed = ref(props.plugin.settings.doneCollapsed);

const handleToggleDone = async (): Promise<void> => {
	doneCollapsed.value = !doneCollapsed.value;

	props.plugin.settings.doneCollapsed = doneCollapsed.value;
	await props.plugin.saveSettings();
};

interface Section {
	id: 'tasks' | 'done';
	/** Заголовок раздела; у задач без группы его нет. */
	title: string | null;
	/** Число в заголовке. */
	count: number;
	tasks: Task[];
	collapsed: boolean;
}

/**
 * Разделы списка сверху вниз: ближайшие невыполненные, под ними «Выполнено».
 * Пустые не показываются: нечего показать - над ними «Задач нет».
 */
const sections = computed<Section[]>(() => {
	const list: Section[] = [];

	if (openTasks.value.length > 0) {
		list.push({ id: 'tasks', title: null, count: openTasks.value.length, tasks: openTasks.value, collapsed: false });
	}

	if (doneTasks.value.length > 0) {
		list.push({
			id: 'done',
			title: 'Выполнено',
			count: doneTasks.value.length,
			tasks: doneTasks.value.slice(0, DONE_SHOWN),
			collapsed: doneCollapsed.value,
		});
	}

	return list;
});

/** Завтра - для рамки карточки. */
const tomorrowStr = computed((): string =>
	moment(todayStr.value, DATE_FORMAT, true).add(1, 'day').format(DATE_FORMAT)
);

/** Последний день текущей недели - воскресенье (сегодня, если сегодня воскресенье). */
const weekEndStr = computed((): string =>
	moment(todayStr.value, DATE_FORMAT, true).isoWeekday(7).format(DATE_FORMAT)
);

/**
 * Вид карточки: красная рамка у просроченной, свой вид у выполненной.
 * Невыполненная на сегодня - рамка активным цветом (просьба пользователя
 * 15.11.2026), на завтра - жёлтая, позже на этой неделе (до воскресенья) -
 * цвета текста (просьба пользователя 04.12.2026). Завтра важнее недели: в
 * субботу воскресная задача - завтрашняя.
 */
const modifierOf = (task: Task): string => {
	if (task.doneDate !== null) return '--is-done';
	if (isOverdue(task, todayStr.value)) return '--is-overdue';

	const day = showDate(task);
	if (day === null) return '';
	if (day === todayStr.value) return '--is-today';
	if (day === tomorrowStr.value) return '--is-tomorrow';

	return day <= weekEndStr.value ? '--is-this-week' : '';
};

const checkbox = (checked: boolean): string => (checked ? '[x]' : '[ ]');

/** Одна строка: перевод строки в тексте свойства развалил бы список. */
const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, ' ');

/**
 * Уровень подзадачи в карточке: на один глубже ближайшего показанного предка
 * (`Подзадача-1-2` - под `Подзадача-1`, просьба пользователя 14.11.2026). Предка
 * без текста нет в карточке - тогда подзадача встаёт уровнем выше, а не под
 * чужого соседа. Подзадачи идут в порядке обхода дерева: предок уже посчитан.
 */
const subtaskDepths = (task: Task): number[] => {
	const depths = new Map<string, number>();

	return task.subtasks.map(({ path }) => {
		let depth = 1;

		for (let length = path.length - 1; length > 0; length--) {
			const parent = depths.get(path.slice(0, length).join('-'));

			if (parent !== undefined) {
				depth = parent + 1;
				break;
			}
		}

		depths.set(path.join('-'), depth);

		return depth;
	});
};

/**
 * Тело карточки - список: сама задача и подзадачи с отступом по уровню. Галочки
 * идут в том же порядке, в каком их номера отдаёт `TaskBody`: 0 - задача, дальше
 * подзадачи в порядке обхода дерева.
 */
const bodyOf = (task: Task): string => {
	const depths = subtaskDepths(task);

	return [
		`- ${checkbox(task.checked)} ${oneLine(task.text)}`,
		...task.subtasks.map((subtask, i) =>
			`${'\t'.repeat(depths[i])}- ${checkbox(subtask.checked)} ${oneLine(subtask.text)}`),
	].join('\n');
};

/** Открыть файл задачи на правку свойств. */
const openTask = async (path: string): Promise<void> => {
	try {
		await props.plugin.app.workspace.openLinkText(path, '', false, { state: { mode: 'source' } });
	} catch (error) {
		console.error(`${path}:`, error);
		new Notice('Не удалось открыть задачу');
	}
};

const handleClickEdit = (task: Task): Promise<void> => openTask(task.path);

/**
 * Галочка в карточке: номер сверху вниз, запись делает карта. На телефоне -
 * короткая вибрация сразу по клику, не дожидаясь записи в файл.
 */
const handleToggle = async (task: Task, index: number): Promise<void> => {
	vibrate();
	await taskMap.toggle(task.path, index);
};

/** Дни недели по ISO: 1 - понедельник. Свои, а не локаль moment: язык Obsidian бывает любым. */
const CARD_WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

/** Месяцы в родительном падеже: «14 июля». */
const CARD_MONTHS = [
	'января',
	'февраля',
	'марта',
	'апреля',
	'мая',
	'июня',
	'июля',
	'августа',
	'сентября',
	'октября',
	'ноября',
	'декабря',
];

/**
 * День в заголовке карточки: «Суббота 14 июля» - день недели, число, месяц
 * (просьба пользователя 14.11.2026; до этого «июль 04 2027»). Год - только если
 * не текущий: «Понедельник 4 октября 2027», иначе дни разных лет не различить.
 * Дата приходит уже строгой `ГГГГ-ММ-ДД`.
 */
const cardDate = (date: string | null): string => {
	if (!date) return 'Без даты';

	const [year, month, day] = date.split('-');
	const weekday = CARD_WEEKDAYS[moment(date, DATE_FORMAT, true).isoWeekday() - 1];
	const text = `${weekday} ${Number(day)} ${CARD_MONTHS[Number(month) - 1]}`;

	return year === todayStr.value.slice(0, 4) ? text : `${text} ${year}`;
};

/**
 * Новая задача: файл с пустыми свойствами сразу открывается на правку, как по
 * кнопке редактирования. В списке он появится, когда заполнят `Задача`.
 */
const handleCreate = async (): Promise<void> => {
	const path = await taskMap.createBlankTask();
	if (path) await openTask(path);
};

let unsubscribe: (() => void) | null = null;
let unsubscribeSettings: (() => void) | null = null;

onMounted(async () => {
	// Подписки до первого await: вкладку могли закрыть, пока идёт индексация.
	unsubscribe = taskMap.onChange(() => {
		todayStr.value = moment().format(DATE_FORMAT);
		tasks.value = taskMap.all();
	});
	unsubscribeSettings = props.plugin.onSettingsChange(() => {
		doneCollapsed.value = props.plugin.settings.doneCollapsed;
	});

	tasks.value = taskMap.all();
	isLoading.value = tasks.value.length === 0;

	try {
		// Карту обычно поднимает плагин на onLayoutReady. Повторный вызов ничего не
		// делает, но список, открытый раньше этого, не останется пустым.
		await taskMap.start();
	} finally {
		isLoading.value = false;
	}
});

onUnmounted(() => {
	unsubscribe?.();
	unsubscribe = null;
	unsubscribeSettings?.();
	unsubscribeSettings = null;
	if (highlightTimer !== null) clearTimeout(highlightTimer);
	highlightTimer = null;
});
</script>
