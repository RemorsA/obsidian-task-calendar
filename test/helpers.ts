import { vi } from 'vitest';
import { App, stringifyFrontmatter, Vault } from './mocks/obsidian';
import { TaskMap } from '../src/taskMap';
import { DEFAULT_SETTINGS } from '../src/types';
import type TaskCalendarPlugin from '../src/TaskCalendarPlugin';

/**
 * Фиксированное «сегодня» для всех тестов: четверг, 13 августа 2026.
 * Август 2026 начинается в субботу, поэтому сетка стартует с 27 июля. Неделя
 * сегодняшнего дня кончается в воскресенье 16 августа.
 */
export const TODAY = '2026-08-13';

/**
 * Подменяется только Date: setImmediate должен остаться настоящим, иначе
 * flushPromises из @vue/test-utils зависнет. setTimeout нужен фейковый - на нём
 * держится debounce обновления задач.
 */
export const useFixedClock = (date = `${TODAY}T12:00:00`): void => {
	vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
	vi.setSystemTime(new Date(date));
};

export interface TaskFixture {
	/** `Задача`. */
	text?: string;
	/** `Выполнено`. */
	checked?: boolean;
	/**
	 * `Дата и время`: день со временем или один день (читается как полночь). По
	 * умолчанию сегодня; null - пустое свойство.
	 */
	date?: string | null;
	/** `Дата выполнения`. */
	doneDate?: string | null;
	/** `Повтор`. */
	repeat?: string | null;
	/**
	 * `Дата переноса` старого файла. Свойство убрано 10.12.2026, плагин его не
	 * пишет и не читает; задано - ключ встаёт в файл, как у старых задач, не
	 * задано - ключа нет, как у новых.
	 */
	legacyMove?: string | null;
	/**
	 * Подзадачи: текст, галочка и, если нужен, номер по уровням (`'1-2'`). Без
	 * номера - подряд верхним уровнем: 1, 2, 3.
	 */
	subtasks?: [string, boolean, string?][];
	/** Текст под блоком свойств. */
	body?: string;
}

/** Свойства задачи в порядке шаблона: так файл пишет и сам плагин. */
export const taskProps = (task: TaskFixture = {}): Record<string, unknown> => {
	const props: Record<string, unknown> = {
		Задача: task.text ?? 'Задача',
		Выполнено: task.checked ?? false,
		'Дата и время': task.date === undefined ? TODAY : task.date,
		'Дата выполнения': task.doneDate ?? null,
		Повтор: task.repeat ?? null,
	};

	if (task.legacyMove !== undefined) props['Дата переноса'] = task.legacyMove;

	(task.subtasks ?? []).forEach(([text, checked, number], i) => {
		props[`Подзадача-${number ?? i + 1}`] = text;
		props[`Подзадача-${number ?? i + 1}-выполнено`] = checked;
	});

	return props;
};

/** Текст файла задачи: блок свойств и, если задан, текст под ним. */
export const taskFileText = (task: TaskFixture = {}): string =>
	`${stringifyFrontmatter(taskProps(task))}\n${task.body ?? ''}`;

export interface PluginDoubleOptions {
	/** Содержимое хранилища: путь -> текст файла. */
	files?: Record<string, string>;
	/** Папки, существующие без файлов внутри. */
	folders?: string[];
	/** Папка для новых задач - значение настройки плагина. */
	tasksFolderPath?: string;
	/** Группа «Выполнено» свёрнута. По умолчанию нет, как у плагина. */
	doneCollapsed?: boolean;
}

export interface PluginDouble {
	plugin: TaskCalendarPlugin;
	app: App;
	vault: Vault;
	taskMap: TaskMap;
	/** Подписчики смены настроек - чтобы проверить отписку. */
	settingsListeners: Set<() => void>;
}

/**
 * Плагин-двойник: карте задач нужны app и settings, компонентам - ещё и карта.
 * `saveSettings` зовёт подписчиков `onSettingsChange`, как настоящий плагин.
 */
export const createPluginDouble = ({
	files = {},
	folders = [],
	tasksFolderPath = '/',
	doneCollapsed = DEFAULT_SETTINGS.doneCollapsed,
}: PluginDoubleOptions = {}): PluginDouble => {
	const app = new App(new Vault(files, folders));
	const settingsListeners = new Set<() => void>();

	const plugin = {
		app,
		settings: { tasksFolderPath, doneCollapsed },
		saveSettings: vi.fn(async () => {
			for (const listener of settingsListeners) listener();
		}),
		onSettingsChange: (listener: () => void) => {
			settingsListeners.add(listener);

			return () => {
				settingsListeners.delete(listener);
			};
		},
	} as unknown as TaskCalendarPlugin;

	const taskMap = new TaskMap(plugin);
	plugin.taskMap = taskMap;

	return {
		plugin,
		app,
		vault: app.vault,
		taskMap,
		settingsListeners,
	};
};
