import { isPf2eHidden } from "./pf2e-cleanup.js";

const MODULE_ID = "sf2e-interactive-table";
const PICKER_APP_ID = "sf2e-chargen-picker-app";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const CATEGORY_META = {
  ancestry: {
    title: "Выбор происхождения",
    icon: "fa-solid fa-dna",
    applyLabel: "Выбрать это происхождение"
  },
  heritage: {
    title: "Выбор наследия",
    icon: "fa-solid fa-code-branch",
    applyLabel: "Выбрать это наследие"
  },
  background: {
    title: "Выбор предыстории",
    icon: "fa-solid fa-book-open",
    applyLabel: "Выбрать эту предысторию"
  },
  class: {
    title: "Выбор класса",
    icon: "fa-solid fa-user-astronaut",
    applyLabel: "Выбрать этот класс"
  }
};

export class CharGenPickerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(options = {}) {
    super(options);
    this.category = options.category ?? "ancestry";
    this.actorId = options.actorId ?? game.user.character?.id ?? null;
    this.searchQuery = "";
    this.items = [];
    this.selectedUuid = null;
    this.selectedDoc = null;
    this.enrichedDescription = "";
    this._loadedCategory = null;
  }

  static DEFAULT_OPTIONS = {
    id: PICKER_APP_ID,
    classes: ["sf2e-chargen-picker"],
    tag: "section",
    window: {
      title: "Выбор параметра персонажа",
      icon: "fa-solid fa-sparkles",
      resizable: true
    },
    position: {
      width: 920,
      height: 620
    },
    actions: {
      selectItem: CharGenPickerApp.#onSelectItem,
      applyItem: CharGenPickerApp.#onApplyItem
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/chargen-picker.hbs`
    }
  };

  /** Собирает все доступные элементы нужного типа из компендиумов и мира */
  async #loadItems() {
    if (this._loadedCategory === this.category && this.items.length > 0) return;

    const results = [];
    const hidePf2e = game.system.id === "pf2e" && isPf2eHidden();

    // 1. Предметы из компендиумов
    for (const pack of game.packs) {
      if (pack.documentName !== "Item") continue;
      if (!pack.testUserPermission(game.user, "OBSERVER")) continue;
      if (hidePf2e && pack.metadata?.packageName === "pf2e") continue;

      const index = await pack.getIndex({ fields: ["img", "type"] });
      for (const entry of index) {
        if (entry.type !== this.category) continue;
        results.push({
          uuid: entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`,
          name: entry.name,
          img: entry.img || "icons/svg/mystery-man.svg",
          source: pack.metadata?.label ?? pack.collection
        });
      }
    }

    // 2. Пользовательские предметы, созданные вручную в самом мире
    for (const item of game.items) {
      if (item.type !== this.category) continue;
      if (!item.testUserPermission(game.user, "OBSERVER")) continue;
      results.push({
        uuid: item.uuid,
        name: item.name,
        img: item.img || "icons/svg/mystery-man.svg",
        source: "Мир"
      });
    }

    results.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    this.items = results;
    this._loadedCategory = this.category;

    // Автоматически выбираем первый элемент в списке для предпросмотра
    if (results.length > 0 && !this.selectedUuid) {
      await this.#loadDetails(results[0].uuid);
    }
  }

  /** Загружает полный документ выбранного элемента и рендерит его описание */
  async #loadDetails(uuid) {
    this.selectedUuid = uuid;
    const doc = await fromUuid(uuid);
    this.selectedDoc = doc ?? null;

    if (!doc) {
      this.enrichedDescription = "";
      return;
    }

    const rawHtml = doc.system?.description?.value ?? "<p>Описание отсутствует.</p>";
    const enricher =
      foundry.applications?.ux?.TextEditor?.implementation?.enrichHTML ??
      TextEditor.enrichHTML;

    this.enrichedDescription = await enricher(rawHtml, {
      async: true,
      relativeTo: doc
    });
  }

  /** Извлекает ключевые характеристики для красивых плашек под названием */
  #extractStats(doc) {
    if (!doc) return [];
    const sys = doc.system ?? {};
    const stats = [];

    if (doc.type === "ancestry") {
      if (sys.hp) stats.push({ label: "Базовые ПЗ", value: sys.hp });
      if (sys.speed) stats.push({ label: "Скорость", value: `${sys.speed} фт.` });
      if (sys.size) stats.push({ label: "Размер", value: String(sys.size).toUpperCase() });
    } else if (doc.type === "class") {
      if (sys.hp) stats.push({ label: "ПЗ за уровень", value: `+${sys.hp}` });
      const keyAbilities = sys.keyAbility?.value ?? [];
      if (keyAbilities.length > 0) {
        stats.push({
          label: "Ключевая хар-ка",
          value: keyAbilities.map((k) => k.toUpperCase()).join(" / ")
        });
      }
    } else if (doc.type === "background") {
      const skills = sys.trainedSkills?.value ?? [];
      if (skills.length > 0) {
        stats.push({ label: "Навык", value: skills.join(", ") });
      }
    }

    return stats;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.#loadItems();

    const meta = CATEGORY_META[this.category] ?? CATEGORY_META.ancestry;
    const query = this.searchQuery.trim().toLowerCase();

    const filteredItems = query
      ? this.items.filter((i) => i.name.toLowerCase().includes(query))
      : this.items;

    const actor = this.actorId ? game.actors.get(this.actorId) : null;

    context.categoryTitle = meta.title;
    context.applyLabel = meta.applyLabel;
    context.searchQuery = this.searchQuery;
    context.totalCount = this.items.length;
    context.hasActor = Boolean(actor);
    context.actorName = actor?.name ?? null;

    context.items = filteredItems.map((item) => ({
      ...item,
      isSelected: item.uuid === this.selectedUuid
    }));

    context.selected = this.selectedDoc
      ? {
          uuid: this.selectedUuid,
          name: this.selectedDoc.name,
          img: this.selectedDoc.img || "icons/svg/mystery-man.svg",
          stats: this.#extractStats(this.selectedDoc),
          description: this.enrichedDescription
        }
      : null;

    return context;
  }

  _onRender(context, options) {
    super._onRender(context, options);

    // Обновляем заголовок окна под текущую категорию
    const meta = CATEGORY_META[this.category] ?? CATEGORY_META.ancestry;
    const titleEl = this.element?.querySelector(".window-title");
    if (titleEl) titleEl.textContent = meta.title;

    // Живой поиск по списку без потери фокуса
    const searchInput = this.element?.querySelector(".cp-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", (event) => {
        this.searchQuery = event.currentTarget.value;
        const q = this.searchQuery.trim().toLowerCase();
        const buttons = this.element.querySelectorAll(".cp-list-item");
        for (const btn of buttons) {
          const name = (btn.dataset.name ?? "").toLowerCase();
          btn.style.display = !q || name.includes(q) ? "" : "none";
        }
      });
    }
  }

  static async #onSelectItem(event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid || uuid === this.selectedUuid) return;
    await this.#loadDetails(uuid);
    this.render();
  }

  static async #onApplyItem() {
    if (!this.selectedDoc) return;

    const actor = this.actorId ? game.actors.get(this.actorId) : null;
    if (!actor) {
      ui.notifications.warn("Сначала выбери или создай лист персонажа, чтобы применить выбор.");
      return;
    }

    try {
      const itemData = this.selectedDoc.toObject();
      await actor.createEmbeddedDocuments("Item", [itemData]);
      ui.notifications.info(`«${this.selectedDoc.name}» добавлено персонажу ${actor.name}!`);
      this.close();
    } catch (err) {
      console.error(`${MODULE_ID} | Ошибка применения элемента:`, err);
      ui.notifications.error("Не удалось добавить элемент на лист персонажа. Подробности в консоли (F12).");
    }
  }
}

/** Открывает окно RPG-выбора для указанной категории и персонажа */
export function openCharGenPicker({ category, actorId }) {
  const existing = foundry.applications.instances.get(PICKER_APP_ID);
  if (existing) {
    existing.category = category;
    existing.actorId = actorId;
    existing.searchQuery = "";
    existing.selectedUuid = null;
    existing.selectedDoc = null;
    existing._loadedCategory = null;
    existing.render({ force: true });
    existing.bringToFront();
  } else {
    new CharGenPickerApp({ category, actorId }).render({ force: true });
  }
}