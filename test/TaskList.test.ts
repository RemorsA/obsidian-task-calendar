import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, VueWrapper } from '@vue/test-utils';
import momentLib from 'moment';
import TaskList from '../src/components/TaskList.vue';
import { MarkdownRenderer, Notice, parseFrontmatter, Platform, TFile } from './mocks/obsidian';
import {
	createPluginDouble,
	PluginDoubleOptions,
	taskFileText,
	TODAY,
	useFixedClock,
} from './helpers';

/** Имя файла, который плагин создаст сейчас: часы стоят на 13.08.2026 12:00:00. */
const NOW_NAME = '20260813_120000';

const mountList = async (options: PluginDoubleOptions = {}) => {
	const context = createPluginDouble(options);
	const wrapper = mount(TaskList, { props: { plugin: context.plugin } });
	await flushPromises();

	return { wrapper, ...context };
};

/** Карточки задач сверху вниз, без группы «Выполнено». */
const cardTexts = (wrapper: VueWrapper): string[] =>
	wrapper.findAll('.task__calendar-list-section.--is-tasks .tasks__item-body').map((body) => body.text().trim());

/** Группа «Выполнено». */
const doneGroup = (wrapper: VueWrapper) => wrapper.find('.task__calendar-list-section.--is-done');

/** Карточки группы «Выполнено» сверху вниз. */
const doneTexts = (wrapper: VueWrapper): string[] =>
	doneGroup(wrapper).findAll('.tasks__item-body').map((body) => body.text().trim());

/** Модификаторы карточек сверху вниз. */
const modifiers = (wrapper: VueWrapper): string[][] =>
	wrapper.findAll('.tasks__item').map((item) => item.classes().filter((name) => name.startsWith('--')));

/** Дать сработать debounce событий хранилища. */
const settle = async () => {
	await vi.advanceTimersByTimeAsync(300);
	await flushPromises();
};

beforeEach(() => {
	useFixedClock();
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('100 ближайших невыполненных', () => {
	it('одним списком без групп: невыполненные по «Дата» и «Время», раньше выше', async () => {
		const { wrapper } = await mountList({
			files: {
				'20260601_090000.md': taskFileText({ text: 'Долг', date: '2026-08-01T10:00:00' }),
				'20260602_090000.md': taskFileText({ text: 'Сегодня вечером', date: `${TODAY}T21:00:00` }),
				'20260603_090000.md': taskFileText({ text: 'Сегодня утром', date: `${TODAY}T08:00:00` }),
				'20260604_090000.md': taskFileText({ text: 'Будущее', date: '2026-09-01T07:00:00' }),
				'20260605_090000.md': taskFileText({ text: 'Перенесли вперёд', date: '2026-08-10T09:00:00', legacyMove: '2026-08-30' }),
			},
		});

		expect(cardTexts(wrapper)).toEqual(['Долг', 'Перенесли вперёд', 'Сегодня утром', 'Сегодня вечером', 'Будущее']);
		expect(wrapper.find('.task__calendar-group').exists()).toBe(false);
		expect(wrapper.find('h2').exists()).toBe(false);
	});

	it('выполненные - не в списке, а в группе «Выполнено» под ним', async () => {
		const { wrapper } = await mountList({
			files: {
				'1.md': taskFileText({ text: 'Открытая' }),
				'2.md': taskFileText({ text: 'Сделано сегодня', checked: true, doneDate: TODAY }),
				'3.md': taskFileText({ text: 'Сделано давно', checked: true, doneDate: '2025-01-01' }),
			},
		});

		expect(cardTexts(wrapper)).toEqual(['Открытая']);
		expect(doneTexts(wrapper)).toEqual(['Сделано сегодня', 'Сделано давно']);
		expect(wrapper.findAll('.task__calendar-list-section').map((section) => section.classes()))
			.toEqual([expect.arrayContaining(['--is-tasks']), expect.arrayContaining(['--is-done'])]);
	});

	it('пустой список и список из одних выполненных так и говорят', async () => {
		const empty = await mountList();
		expect(empty.wrapper.find('.task__calendar-list-empty').text()).toBe('Задач нет');

		const done = await mountList({ files: { '1.md': taskFileText({ checked: true, doneDate: TODAY }) } });
		expect(done.wrapper.find('.task__calendar-list-empty').text()).toBe('Задач нет');
		expect(doneTexts(done.wrapper)).toEqual(['Задача']);
	});

	it('просроченные первыми отдельным правилом; старая «Дата переноса» на просрочку и место не влияет', async () => {
		const { wrapper } = await mountList({
			files: {
				'a.md': taskFileText({ text: 'Сегодня', date: `${TODAY}T08:00:00` }),
				'b.md': taskFileText({ text: 'Перенесли назад', date: '2026-08-20T08:00:00', legacyMove: '2026-08-10' }),
				'c.md': taskFileText({ text: 'Перенесли вперёд', date: '2026-08-01T08:00:00', legacyMove: '2026-08-15' }),
			},
		});

		expect(cardTexts(wrapper)).toEqual(['Перенесли вперёд', 'Сегодня', 'Перенесли назад']);
		expect(modifiers(wrapper)).toEqual([['--is-overdue'], ['--is-today'], []]);
	});

	it('не больше 100 задач - ближайшие', async () => {
		const files: Record<string, string> = {};
		for (let i = 0; i < 105; i++) {
			const day = momentLib('2026-08-01').add(i, 'day').format('YYYY-MM-DD');
			files[`${i}.md`] = taskFileText({ text: `Задача ${i}`, date: `${day}T08:00:00` });
		}

		const { wrapper } = await mountList({ files });
		const texts = cardTexts(wrapper);

		expect(texts).toHaveLength(100);
		expect(texts[0]).toBe('Задача 0');
		expect(texts[99]).toBe('Задача 99');
	});

	it('без даты - внизу, одинаковое время - раньше созданный файл выше', async () => {
		const { wrapper } = await mountList({
			files: {
				'20260810_090000.md': taskFileText({ text: 'Без даты', date: null }),
				'20260801_090000.md': taskFileText({ text: 'Создана раньше', date: `${TODAY}T08:00:00` }),
				'20260805_090000.md': taskFileText({ text: 'Создана позже', date: `${TODAY}T08:00:00` }),
			},
		});

		expect(cardTexts(wrapper)).toEqual(['Создана раньше', 'Создана позже', 'Без даты']);
	});
});

describe('группа «Выполнено»', () => {
	/** Выполненная задача: время выполнения - с точностью до минуты, как пишет плагин. */
	const done = (text: string, doneDate: string, date = '2026-08-01T08:00:00') =>
		taskFileText({ text, date, checked: true, doneDate });

	it('под списком, заголовок - кнопка со стрелкой и числом; только что выполненные сверху', async () => {
		const { wrapper } = await mountList({
			files: {
				'20260801_090000.md': done('Вчера', '2026-08-12T18:00:00', '2026-08-20T08:00:00'),
				'20260802_090000.md': done('Только что', `${TODAY}T11:59:00`),
				'20260803_090000.md': done('Утром', `${TODAY}T08:30:00`),
				'20260804_090000.md': done('Давно', '2025-01-01T08:00:00'),
				'20260805_090000.md': taskFileText({ text: 'Открытая' }),
			},
		});

		const heading = doneGroup(wrapper).find('h2.task__calendar-group-heading');
		const toggle = heading.find('button.task__calendar-group-toggle');

		expect(toggle.find('.task__calendar-group-arrow').exists()).toBe(true);
		expect(toggle.find('.task__calendar-group-title').text()).toBe('Выполнено');
		expect(toggle.find('.task__calendar-group-count').text()).toBe('4');
		expect(toggle.attributes('aria-expanded')).toBe('true');
		expect(doneTexts(wrapper)).toEqual(['Только что', 'Утром', 'Вчера', 'Давно']);
		// День в заголовке карточки - день задачи, как в списке.
		expect(doneGroup(wrapper).findAll('.tasks__item-date').map((date) => date.text()))
			.toEqual(['Суббота 1 августа', 'Суббота 1 августа', 'Четверг 20 августа', 'Суббота 1 августа']);
		expect(doneGroup(wrapper).findAll('.tasks__item').every((item) => item.classes('--is-done'))).toBe(true);
	});

	it('видно не больше 20 - только что выполненные; число в заголовке - все выполненные', async () => {
		const files: Record<string, string> = {};
		for (let i = 0; i < 25; i++) {
			const moment = momentLib('2026-07-01T08:00:00').add(i, 'hour').format('YYYY-MM-DD[T]HH:mm:ss');
			files[`${i}.md`] = done(`Сделано ${i}`, moment);
		}

		const { wrapper } = await mountList({ files });
		const texts = doneTexts(wrapper);

		expect(texts).toHaveLength(20);
		expect(texts[0]).toBe('Сделано 24');
		expect(texts[19]).toBe('Сделано 5');
		expect(doneGroup(wrapper).find('.task__calendar-group-count').text()).toBe('25');
	});

	it('выполненные в одну минуту - позже созданный файл выше', async () => {
		const { wrapper } = await mountList({
			files: {
				'20260801_090000.md': done('Создана раньше', `${TODAY}T10:00:00`),
				'20260805_090000.md': done('Создана позже', `${TODAY}T10:00:00`),
			},
		});

		expect(doneTexts(wrapper)).toEqual(['Создана позже', 'Создана раньше']);
	});

	it('сворачивается заголовком: карточки остаются, но недоступны; состояние - в настройках', async () => {
		const { wrapper, plugin } = await mountList({ files: { 'a.md': done('Сделано', `${TODAY}T10:00:00`) } });
		const toggle = () => doneGroup(wrapper).find('.task__calendar-group-toggle');
		const body = () => doneGroup(wrapper).find('.task__calendar-list-section-body');

		expect(body().attributes('inert')).toBeUndefined();

		await toggle().trigger('click');
		await flushPromises();

		expect(doneGroup(wrapper).classes()).toContain('--is-collapsed');
		expect(toggle().attributes('aria-expanded')).toBe('false');
		expect(body().attributes()).toHaveProperty('inert');
		expect(doneTexts(wrapper)).toEqual(['Сделано']);
		expect(doneGroup(wrapper).find('.task__calendar-group-count').text()).toBe('1');
		expect(plugin.settings.doneCollapsed).toBe(true);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);

		await toggle().trigger('click');
		await flushPromises();

		expect(doneGroup(wrapper).classes()).not.toContain('--is-collapsed');
		expect(body().attributes('inert')).toBeUndefined();
		expect(plugin.settings.doneCollapsed).toBe(false);
	});

	it('свёрнутая в настройках остаётся свёрнутой', async () => {
		const { wrapper } = await mountList({
			doneCollapsed: true,
			files: { 'a.md': done('Сделано', `${TODAY}T10:00:00`) },
		});

		expect(doneGroup(wrapper).classes()).toContain('--is-collapsed');
		expect(doneGroup(wrapper).find('.task__calendar-group-toggle').attributes('aria-expanded')).toBe('false');
	});

	it('подчёркивание заголовка - отдельный элемент под кнопкой, а не её рамка', async () => {
		const { wrapper } = await mountList({ files: { 'a.md': done('Сделано', `${TODAY}T10:00:00`) } });
		const heading = doneGroup(wrapper).find('.task__calendar-group-heading');

		expect(heading.find('.task__calendar-group-line').attributes('aria-hidden')).toBe('true');
		expect(heading.find('.task__calendar-group-toggle .task__calendar-group-line').exists()).toBe(false);
	});

	it('снятая галочка в группе возвращает задачу в список', async () => {
		const { wrapper, vault } = await mountList({ files: { 'a.md': done('Сделано', `${TODAY}T10:00:00`) } });

		await doneGroup(wrapper).find('input.task-list-item-checkbox').trigger('click');
		await flushPromises();

		expect(parseFrontmatter(vault.contentOf('a.md') ?? '')).toMatchObject({ Выполнено: false, 'Дата выполнения': null, 'Время выполнения': null });
		expect(cardTexts(wrapper)).toEqual(['Сделано']);
		expect(doneGroup(wrapper).exists()).toBe(false);
	});

});

describe('карточка', () => {
	const PATH = 'Задачи/20260810_090000.md';

	it('заголовок - день из «Дата» (старая «Дата переноса» не влияет), тело - задача и подзадачи', async () => {
		const { wrapper } = await mountList({
			files: {
				[PATH]: taskFileText({
					text: 'Купить',
					date: '2026-08-10',
					legacyMove: '2026-08-20',
					subtasks: [['молоко', true], ['хлеб', false]],
				}),
			},
		});
		const card = wrapper.find('.tasks__item');
		const boxes = card.findAll('input.task-list-item-checkbox');

		expect(card.find('.tasks__item-date').text()).toBe('Понедельник 10 августа');
		expect(card.find('.tasks__item-body').text()).toContain('Купить');
		expect(boxes.map((box) => (box.element as HTMLInputElement).checked)).toEqual([false, true, false]);
	});

	it('день в заголовке - «Суббота 14 июля»: день недели, число, месяц; год - только не текущий', async () => {
		const { wrapper } = await mountList({
			files: {
				'а.md': taskFileText({ text: 'Август', date: '2026-08-14' }),
				'б.md': taskFileText({ text: 'Июль', date: '2027-07-04' }),
				'в.md': taskFileText({ text: 'Январь', date: '2027-01-09' }),
			},
		});

		expect(wrapper.findAll('.tasks__item-date').map((date) => date.text()))
			.toEqual(['Пятница 14 августа', 'Суббота 9 января 2027', 'Воскресенье 4 июля 2027']);
	});

	it('у задачи без даты в заголовке так и написано', async () => {
		const { wrapper } = await mountList({ files: { [PATH]: taskFileText({ date: null }) } });

		expect(wrapper.find('.tasks__item-date').text()).toBe('Без даты');
	});

	it('рамка: просроченная, сегодня, завтра, эта неделя до воскресенья; дальше и без даты - без рамки', async () => {
		// Сегодня четверг 13 августа: завтра - пятница, неделя кончается в воскресенье 16-го.
		const { wrapper } = await mountList({
			files: {
				'1.md': taskFileText({ date: '2026-08-01' }),
				'2.md': taskFileText({ date: `${TODAY}T21:00:00` }),
				'3.md': taskFileText({ date: '2026-08-14' }),
				'4.md': taskFileText({ date: '2026-08-15' }),
				'5.md': taskFileText({ date: '2026-08-16T23:00:00' }),
				'6.md': taskFileText({ date: '2026-08-17' }),
				'7.md': taskFileText({ date: null }),
			},
		});

		expect(modifiers(wrapper)).toEqual([
			['--is-overdue'],
			['--is-today'],
			['--is-tomorrow'],
			['--is-this-week'],
			['--is-this-week'],
			[],
			[],
		]);
	});

	it('в субботу воскресная задача - завтрашняя, понедельник - уже следующая неделя', async () => {
		vi.setSystemTime(new Date(2026, 7, 15, 12, 0, 0));
		const { wrapper } = await mountList({
			files: {
				'1.md': taskFileText({ date: '2026-08-16' }),
				'2.md': taskFileText({ date: '2026-08-17' }),
			},
		});

		expect(modifiers(wrapper)).toEqual([['--is-tomorrow'], []]);
	});

	it('в воскресенье завтрашний понедельник - жёлтый, недели дальше нет', async () => {
		vi.setSystemTime(new Date(2026, 7, 16, 12, 0, 0));
		const { wrapper } = await mountList({
			files: {
				'1.md': taskFileText({ date: '2026-08-17' }),
				'2.md': taskFileText({ date: '2026-08-18' }),
			},
		});

		expect(modifiers(wrapper)).toEqual([['--is-tomorrow'], []]);
	});

	it('выполненная сегодня - вид выполненной, без рамки сегодняшней', async () => {
		const { wrapper } = await mountList({
			files: { '1.md': taskFileText({ date: TODAY, checked: true, doneDate: `${TODAY}T10:00:00` }) },
		});

		expect(modifiers(wrapper)).toEqual([['--is-done']]);
	});

	it('кнопка редактирования открывает файл задачи на правку', async () => {
		const { wrapper, app } = await mountList({ files: { [PATH]: taskFileText() } });

		await wrapper.find('.tasks__item-edit-button').trigger('click');
		await flushPromises();

		expect(app.workspace.openLinkCalls).toEqual([{
			linktext: PATH,
			sourcePath: '',
			newLeaf: false,
			openViewState: { state: { mode: 'source' } },
		}]);
	});

	it('файл не открылся - уведомление', async () => {
		const { wrapper, app } = await mountList({ files: { [PATH]: taskFileText() } });
		app.workspace.openLinkFails = true;
		vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await wrapper.find('.tasks__item-edit-button').trigger('click');
		await flushPromises();

		expect(Notice.messages).toContain('Не удалось открыть задачу');
	});

	it('галочка задачи закрывает её, и карточка уходит из списка в «Выполнено»', async () => {
		const { wrapper, vault } = await mountList({ files: { [PATH]: taskFileText({ text: 'Дело' }) } });

		await wrapper.find('input.task-list-item-checkbox').trigger('click');
		await flushPromises();

		expect(parseFrontmatter(vault.contentOf(PATH) ?? '')).toMatchObject({
			Выполнено: true,
			'Дата выполнения': '2026-08-13',
			'Время выполнения': '12:00',
		});
		expect(cardTexts(wrapper)).toEqual([]);
		expect(doneTexts(wrapper)).toEqual(['Дело']);
	});

	it('на телефоне галочка отзывается вибрацией сразу, на компьютере - нет', async () => {
		const vibrate = vi.fn();
		Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });

		try {
			const { wrapper, vault } = await mountList({ files: { [PATH]: taskFileText({ subtasks: [['Раз', false]] }) } });

			await wrapper.findAll('input.task-list-item-checkbox')[1].trigger('click');
			expect(vibrate).not.toHaveBeenCalled();

			Platform.isMobile = true;
			await wrapper.findAll('input.task-list-item-checkbox')[1].trigger('click');
			// Вибрация - до записи: отклик не ждёт файла.
			expect(vibrate).toHaveBeenCalledWith(100);
			await flushPromises();

			expect(parseFrontmatter(vault.contentOf(PATH) ?? '')?.['Подзадача-1-выполнено']).toBe(false);
		} finally {
			Platform.isMobile = false;
			Reflect.deleteProperty(navigator, 'vibrate');
		}
	});

	it('вложенные подзадачи - с отступом по уровню; без показанного родителя - уровнем выше', async () => {
		await mountList({
			files: {
				[PATH]: taskFileText({
					text: 'Главная задача',
					subtasks: [['Раз', false], ['Раз-раз', true, '1-1'], ['Раз-два', false, '1-2'], ['Без родителя', false, '3-1']],
				}),
			},
		});

		expect(MarkdownRenderer.calls[MarkdownRenderer.calls.length - 1].markdown).toBe([
			'- [ ] Главная задача',
			'\t- [ ] Раз',
			'\t\t- [x] Раз-раз',
			'\t\t- [ ] Раз-два',
			'\t- [ ] Без родителя',
		].join('\n'));
	});

	it('галочка вложенной подзадачи пишет её «-выполнено»', async () => {
		const { wrapper, vault } = await mountList({
			files: { [PATH]: taskFileText({ subtasks: [['Раз', false], ['Раз-раз', false, '1-1'], ['Раз-два', false, '1-2']] }) },
		});

		await wrapper.findAll('input.task-list-item-checkbox')[3].trigger('click');
		await flushPromises();

		expect(parseFrontmatter(vault.contentOf(PATH) ?? '')).toMatchObject({
			'Подзадача-1-1-выполнено': false,
			'Подзадача-1-2-выполнено': true,
		});
	});

	it('галочка подзадачи пишет свою подзадачу', async () => {
		const { wrapper, vault } = await mountList({
			files: { [PATH]: taskFileText({ subtasks: [['Раз', false], ['Два', false]] }) },
		});

		await wrapper.findAll('input.task-list-item-checkbox')[2].trigger('click');
		await flushPromises();

		expect(parseFrontmatter(vault.contentOf(PATH) ?? '')).toMatchObject({
			Выполнено: false,
			'Подзадача-1-выполнено': false,
			'Подзадача-2-выполнено': true,
		});
	});

	it('выполненный повтор: в списке остаётся следующий, на завтра', async () => {
		const { wrapper } = await mountList({
			files: { [PATH]: taskFileText({ text: 'Полить фикус', repeat: 'Каждый день' }) },
		});

		await wrapper.find('input.task-list-item-checkbox').trigger('click');
		await flushPromises();

		expect(cardTexts(wrapper)).toEqual(['Полить фикус']);
		expect(wrapper.find('.task__calendar-list-section.--is-tasks .tasks__item-date').text()).toBe('Пятница 14 августа');
		expect(doneTexts(wrapper)).toEqual(['Полить фикус']);
	});

});

describe('кнопка новой задачи', () => {
	it('внизу списка одна кнопка с плюсом, полей создания нет', async () => {
		const { wrapper } = await mountList({ files: { 'a.md': taskFileText() } });
		const buttons = wrapper.findAll('.task__calendar-create-open');

		expect(buttons).toHaveLength(1);
		expect(buttons[0].attributes('aria-label')).toBe('Новая задача');
		// Полоса кнопок - последняя в колонке, после карточек: прилипает к низу.
		// Плюс в ней справа, последним.
		const actions = wrapper.find('.task__calendar-list-actions');
		expect(wrapper.find('.task__calendar-list').element.lastElementChild).toBe(actions.element);
		expect(actions.element.lastElementChild).toBe(buttons[0].element);
		// Поля только у галочек карточек: ни текста, ни даты, ни повтора.
		expect(wrapper.findAll('textarea, input:not([type="checkbox"])')).toHaveLength(0);
	});

	it('создаёт файл с сегодняшним днём и 08:00, остальное пустое, и сразу открывает его на правку', async () => {
		const { wrapper, vault, app } = await mountList({ tasksFolderPath: '/Задачи', folders: ['Задачи'] });

		await wrapper.find('.task__calendar-create-open').trigger('click');
		await flushPromises();

		const path = `Задачи/${NOW_NAME}.md`;
		expect(parseFrontmatter(vault.contentOf(path) ?? '')).toEqual({
			Задача: null,
			Выполнено: false,
			Дата: '2026-08-13',
			Время: '08:00',
			'Дата выполнения': null,
			'Время выполнения': null,
			Повтор: null,
		});
		expect(app.workspace.openLinkCalls).toEqual([{
			linktext: path,
			sourcePath: '',
			newLeaf: false,
			openViewState: { state: { mode: 'source' } },
		}]);
		// Пустой файл - ещё не задача: в списке его нет, пока не заполнят «Задача».
		expect(cardTexts(wrapper)).toEqual([]);
	});

	it('заполнили «Задача» - карточка появляется в списке', async () => {
		const { wrapper, vault } = await mountList({ tasksFolderPath: '/' });

		await wrapper.find('.task__calendar-create-open').trigger('click');
		await flushPromises();
		await vault.modify(new TFile(`${NOW_NAME}.md`), taskFileText({ text: 'Купить молоко' }));
		await settle();

		expect(cardTexts(wrapper)).toEqual(['Купить молоко']);
	});

	it('файл не создался - не открывается ничего', async () => {
		const { wrapper, vault, app } = await mountList({ tasksFolderPath: '/' });
		vault.failures.create = new Set([`${NOW_NAME}.md`]);
		vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await wrapper.find('.task__calendar-create-open').trigger('click');
		await flushPromises();

		expect(Notice.messages).toContain('Не удалось создать задачу');
		expect(app.workspace.openLinkCalls).toEqual([]);
	});
});

describe('кнопка «Наверх»', () => {
	/**
	 * Тело вкладки Obsidian: `VueView` монтирует список во вложенный div внутри
	 * него, прокручивается оно. jsdom прокручивать не умеет - вызовы запоминаем.
	 */
	let viewContent: HTMLElement;
	let scrollCalls: unknown[];

	beforeEach(() => {
		scrollCalls = [];
		viewContent = document.createElement('div');
		viewContent.className = 'view-content';
		Object.defineProperty(viewContent, 'scrollTo', {
			value: (options: unknown) => scrollCalls.push(options),
		});
		viewContent.appendChild(document.createElement('div'));
		document.body.appendChild(viewContent);
	});

	afterEach(() => {
		viewContent.remove();
		Reflect.deleteProperty(window, 'matchMedia');
	});

	/** Список, смонтированный как во вкладке Obsidian. */
	const mountInView = async () => {
		const { plugin } = createPluginDouble({ files: { 'a.md': taskFileText() } });
		const wrapper = mount(TaskList, {
			props: { plugin },
			attachTo: viewContent.firstElementChild as HTMLElement,
		});
		await flushPromises();

		return wrapper;
	};

	it('слева в полосе кнопок, плюс справа', async () => {
		const { wrapper } = await mountList({ files: { 'a.md': taskFileText() } });
		const actions = wrapper.find('.task__calendar-list-actions');
		const button = actions.find('.task__calendar-scroll-top');

		expect(button.attributes('aria-label')).toBe('Наверх');
		expect(button.attributes('type')).toBe('button');
		expect(actions.element.firstElementChild).toBe(button.element);
		expect(actions.findAll('button').map((item) => item.attributes('aria-label'))).toEqual(['Наверх', 'Новая задача']);
	});

	it('плавно прокручивает вкладку к самому началу', async () => {
		const wrapper = await mountInView();

		await wrapper.find('.task__calendar-scroll-top').trigger('click');

		expect(scrollCalls).toEqual([{ top: 0, behavior: 'smooth' }]);
		wrapper.unmount();
	});

	it('без анимации, если система просит меньше движения', async () => {
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			value: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
		});
		const wrapper = await mountInView();

		await wrapper.find('.task__calendar-scroll-top').trigger('click');

		expect(scrollCalls).toEqual([{ top: 0, behavior: 'auto' }]);
		wrapper.unmount();
	});

	it('вне вкладки Obsidian прокручивать нечего - ничего и не падает', async () => {
		const { wrapper } = await mountList({ files: { 'a.md': taskFileText() } });

		await wrapper.find('.task__calendar-scroll-top').trigger('click');

		expect(scrollCalls).toEqual([]);
	});
});

describe('клик по дню календаря', () => {
	/** Первая ячейка сетки августа 2026: месяц начинается в субботу. */
	const GRID_START = '2026-07-27';

	/** Ячейка дня в календаре списка - по смещению от начала сетки. */
	const dayCell = (wrapper: VueWrapper, date: string) =>
		wrapper.findAll('.week-day')[momentLib(date).diff(momentLib(GRID_START), 'days')];

	/**
	 * jsdom не умеет scrollIntoView: подменяем на время теста и запоминаем, какую
	 * карточку и с какими параметрами прокрутили.
	 */
	const scrolled: { element: Element; options: unknown }[] = [];

	beforeEach(() => {
		scrolled.length = 0;
		Object.defineProperty(Element.prototype, 'scrollIntoView', {
			configurable: true,
			value(this: Element, options: unknown) {
				scrolled.push({ element: this, options });
			},
		});
	});

	afterEach(() => {
		Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
		Reflect.deleteProperty(window, 'matchMedia');
	});

	/** Текст карточки, к которой прокрутили. */
	const scrolledTexts = (): string[] =>
		scrolled.map(({ element }) => element.querySelector('.tasks__item-body')?.textContent?.trim() ?? '');

	it('календарь сверху, клик по дню прокручивает к первой задаче этого дня', async () => {
		const { wrapper } = await mountList({
			files: {
				'20260801_090000.md': taskFileText({ text: 'Сегодня', date: `${TODAY}T08:00:00` }),
				'20260802_090000.md': taskFileText({ text: 'Двадцатое вечером', date: '2026-08-20T20:00:00' }),
				'20260803_090000.md': taskFileText({ text: 'Двадцатое утром', date: '2026-08-20T08:00:00' }),
				'20260804_090000.md': taskFileText({ text: 'Двадцать первое', date: '2026-08-21' }),
			},
		});

		expect(wrapper.find('.task__calendar-list').element.firstElementChild?.classList)
			.toContain('task__calendar-container');

		await dayCell(wrapper, '2026-08-20').trigger('click');

		expect(scrolledTexts()).toEqual(['Двадцатое утром']);
		expect(scrolled[0].options).toEqual({ behavior: 'smooth', block: 'start' });
		// Список не фильтруется и не перестраивается: выбранного дня нет.
		expect(cardTexts(wrapper)).toEqual(['Сегодня', 'Двадцатое утром', 'Двадцатое вечером', 'Двадцать первое']);
		expect(wrapper.find('.--is-focused').exists()).toBe(false);
	});

	it('просроченный день - к его первой задаче наверху списка', async () => {
		const { wrapper } = await mountList({
			files: {
				'a.md': taskFileText({ text: 'Сегодня', date: TODAY }),
				'b.md': taskFileText({ text: 'Долг', date: '2026-08-01' }),
			},
		});

		await dayCell(wrapper, '2026-08-01').trigger('click');

		expect(scrolledTexts()).toEqual(['Долг']);
	});

	it('день без задач, день повтора и день одних выполненных - ничего не происходит', async () => {
		const { wrapper } = await mountList({
			files: {
				'a.md': taskFileText({ text: 'Зарядка', repeat: 'Каждую неделю' }),
				'b.md': taskFileText({ text: 'Сделано', date: '2026-08-21', checked: true, doneDate: TODAY }),
			},
		});
		const before = wrapper.html();

		for (const day of ['2026-08-19', '2026-08-20', '2026-08-21']) {
			await dayCell(wrapper, day).trigger('click');
		}

		expect(scrolled).toEqual([]);
		expect(wrapper.html()).toBe(before);
	});

	it('карточка за пределом 100 ближайших - точка есть, прокручивать не к чему', async () => {
		const files: Record<string, string> = {};
		for (let i = 0; i < 101; i++) {
			files[`${i}.md`] = taskFileText({ text: `Задача ${i}`, date: `${TODAY}T08:00:00` });
		}
		files['поздняя.md'] = taskFileText({ text: 'Поздняя', date: '2026-08-20' });

		const { wrapper } = await mountList({ files });

		expect(dayCell(wrapper, '2026-08-20').find('.week-day--dot').exists()).toBe(true);

		await dayCell(wrapper, '2026-08-20').trigger('click');

		expect(scrolled).toEqual([]);
	});

	it('система просит меньше движения - прокрутка без анимации', async () => {
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			value: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
		});
		const { wrapper } = await mountList({ files: { 'a.md': taskFileText({ date: '2026-08-20' }) } });

		await dayCell(wrapper, '2026-08-20').trigger('click');

		expect(scrolled.map(({ options }) => options)).toEqual([{ behavior: 'auto', block: 'start' }]);
	});

	/** Тексты подсвеченных карточек сверху вниз - и в списке, и в «Выполнено». */
	const highlightedTexts = (wrapper: VueWrapper): string[] =>
		wrapper.findAll('.tasks__item.--is-highlighted').map((item) => item.find('.tasks__item-body').text().trim());

	it('карточки дня подсвечиваются зелёным и через минуту гаснут, выполненные - нет', async () => {
		const { wrapper } = await mountList({
			files: {
				'a.md': taskFileText({ text: 'Завтра утром', date: '2026-08-14T08:00:00' }),
				'b.md': taskFileText({ text: 'Завтра вечером', date: '2026-08-14T20:00:00' }),
				'c.md': taskFileText({ text: 'Двадцатое', date: '2026-08-20' }),
				'd.md': taskFileText({ text: 'Сделано', date: '2026-08-14', checked: true, doneDate: TODAY }),
			},
		});

		expect(highlightedTexts(wrapper)).toEqual([]);

		await dayCell(wrapper, '2026-08-14').trigger('click');

		expect(highlightedTexts(wrapper)).toEqual(['Завтра утром', 'Завтра вечером']);
		// Рамка дня остаётся, подсветка - поверх неё.
		expect(modifiers(wrapper)[0]).toEqual(['--is-tomorrow', '--is-highlighted']);

		await vi.advanceTimersByTimeAsync(59_999);
		expect(highlightedTexts(wrapper)).toHaveLength(2);

		await vi.advanceTimersByTimeAsync(1);
		expect(highlightedTexts(wrapper)).toEqual([]);
	});

	it('клик по другому дню переносит подсветку и отсчитывает время заново', async () => {
		const { wrapper } = await mountList({
			files: {
				'a.md': taskFileText({ text: 'Двадцатое', date: '2026-08-20' }),
				'b.md': taskFileText({ text: 'Двадцать первое', date: '2026-08-21' }),
			},
		});

		await dayCell(wrapper, '2026-08-20').trigger('click');
		await vi.advanceTimersByTimeAsync(40_000);
		await dayCell(wrapper, '2026-08-21').trigger('click');

		expect(highlightedTexts(wrapper)).toEqual(['Двадцать первое']);

		await vi.advanceTimersByTimeAsync(40_000);
		expect(highlightedTexts(wrapper)).toEqual(['Двадцать первое']);

		await vi.advanceTimersByTimeAsync(20_000);
		expect(highlightedTexts(wrapper)).toEqual([]);
	});

	it('прокручивать не к чему - подсветки нет', async () => {
		const files: Record<string, string> = {};
		for (let i = 0; i < 100; i++) {
			files[`${i}.md`] = taskFileText({ text: `Задача ${i}`, date: `${TODAY}T08:00:00` });
		}
		files['поздняя.md'] = taskFileText({ text: 'Поздняя', date: '2026-08-20' });

		const { wrapper } = await mountList({ files });

		await dayCell(wrapper, '2026-08-20').trigger('click');

		expect(highlightedTexts(wrapper)).toEqual([]);
	});

	it('кнопка новой задачи: «Дата» - сегодня, «Время» - 08:00, клик по дню на неё не влияет', async () => {
		const { wrapper, vault } = await mountList({
			tasksFolderPath: '/',
			files: { 'a.md': taskFileText({ date: '2026-08-20' }) },
		});

		await dayCell(wrapper, '2026-08-20').trigger('click');
		await wrapper.find('.task__calendar-create-open').trigger('click');
		await flushPromises();

		expect(parseFrontmatter(vault.contentOf(`${NOW_NAME}.md`) ?? '')).toMatchObject({ Дата: TODAY, Время: '08:00' });
	});
});

describe('связь с картой', () => {
	it('правка свойств в файле сразу видна в карточке', async () => {
		const { wrapper, vault } = await mountList({ files: { 'a.md': taskFileText({ text: 'Было' }) } });

		await vault.modify(new TFile('a.md'), taskFileText({ text: 'Стало', date: '2026-08-14' }));
		await settle();

		expect(cardTexts(wrapper)).toEqual(['Стало']);
		expect(wrapper.find('.tasks__item-date').text()).toBe('Пятница 14 августа');
	});

	it('при размонтировании отписывается от настроек', async () => {
		const { wrapper, settingsListeners } = await mountList();

		expect(settingsListeners.size).toBe(1);

		wrapper.unmount();

		expect(settingsListeners.size).toBe(0);
	});

	it('удалённая задача уходит из списка', async () => {
		const { wrapper, vault } = await mountList({ files: { 'a.md': taskFileText() } });

		await vault.delete(new TFile('a.md'));
		await settle();

		expect(wrapper.findAll('.tasks__item')).toHaveLength(0);
	});

	it('при размонтировании отписывается от карты', async () => {
		const context = createPluginDouble();
		const unsubscribe = vi.fn();
		const onChange = vi.spyOn(context.taskMap, 'onChange').mockReturnValue(unsubscribe);

		const wrapper = mount(TaskList, { props: { plugin: context.plugin } });
		await flushPromises();

		expect(unsubscribe).not.toHaveBeenCalled();

		wrapper.unmount();

		// Подписан и список, и календарь над ним - отписываются оба.
		expect(onChange).toHaveBeenCalledTimes(2);
		expect(unsubscribe).toHaveBeenCalledTimes(2);
	});
});
