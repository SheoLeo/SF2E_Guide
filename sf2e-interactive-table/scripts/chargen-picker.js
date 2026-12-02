import { isPf2eHidden } from "./pf2e-cleanup.js";

const MODULE_ID = "sf2e-interactive-table";
const PICKER_APP_ID = "sf2e-chargen-picker-app";
const BLOCKED_SETTING_KEY = "blockedPickerItems";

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

const RARITY_LABELS = {
  common: "Обычная",
  uncommon: "Необычная",
  rare: "Редкая",
  unique: "Уникальная"
};

/** Регистрируем настройку мира для хранения списка заблокированных UUID */
export function registerPickerSettings() {
  game.settings.register(MODULE_ID, BLOCKED_SETTING_KEY, {
    name: "Blocked CharGen Picker Items",
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: () => refreshCharGenPicker()
  });
}

function getBlockedSet() {
  try {
    const raw = game.settings.get(MODULE_ID, BLOCKED_SETTING_KEY);
    return new Set(Array.isArray(raw) ? raw : []);
  } catch {
    return new Set();
  }
}

async function saveBlockedSet(blockedSet) {
  await game.settings.set(MODULE_ID, BLOCKED_SETTING_KEY, [...blockedSet]);
}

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
      width: 940,
      height: 640
    },
    actions: {
      selectItem: CharGenPickerApp.#onSelectItem,
      applyItem: CharGenPickerApp.#onApplyItem,
      toggleBlockItem: CharGenPickerApp.#onToggleBlockItem,
      toggleBlockRarity: CharGenPickerApp.#onToggleBlockRarity,
      unblockCategory: CharGenPickerApp.#onUnblockCategory
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/chargen-picker.hbs`
    }
  };

  /** Собирает все доступные элементы нужного типа вместе с их редкостью */
  async #loadItems() {
    if (this._loadedCategory === this.category && this.items.length > 0) return;

    const results = [];
    const hidePf2e = game.system.id === "pf2e" && isPf2eHidden();

    // 1. Предметы из компендиумов
    for (const pack of game.packs) {
      if (pack.documentName !== "Item") continue;
      if (!pack.testUserPermission(game.user, "OBSERVER")) continue;
      if (hidePf2e && pack.metadata?.packageName === "pf2e") continue;

      const index = await pack.getIndex({
        fields: ["img", "type", "system.traits.rarity"]
      });

      for (const entry of index) {
        if (entry.type !== this.category) continue;
        const rarity = entry.system?.traits?.rarity ?? "common";
        results.push({
          uuid: entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`,
          name: entry.name,
          img: entry.img || "icons/svg/mystery-man.svg",
          source: pack.metadata?.label ?? pack.collection,
          rarity
        });
      }
    }

    // 2. Пользовательские предметы, созданные вручную в мире
    for (const item of game.items) {
      if (item.type !== this.category) continue;
      if (!item.testUserPermission(game.user, "OBSERVER")) continue;
      results.push({
        uuid: item.uuid,
        name: item.name,
        img: item.img || "icons/svg/mystery-man.svg",
        source: "Мир",
        rarity: item.system?.traits?.rarity ?? "common"
      });
    }

    results.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    this.items = results;
    this._loadedCategory = this.category;

    if (results.length > 0 && !this.selectedUuid) {
      await this.#loadDetails(results[0].uuid);
    }
  }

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
    const blockedSet = getBlockedSet();
    const query = this.searchQuery.trim().toLowerCase();

    const filteredItems = query
      ? this.items.filter((i) => i.name.toLowerCase().includes(query))
      : this.items;

    const actor = this.actorId ? game.actors.get(this.actorId) : null;

    const uncommonItems = this.items.filter((i) => i.rarity === "uncommon");
    const rareItems = this.items.filter((i) => i.rarity === "rare" || i.rarity === "unique");
    const blockedInCategoryCount = this.items.filter((i) => blockedSet.has(i.uuid)).length;

    context.isGM = game.user.isGM;
    context.categoryTitle = meta.title;
    context.applyLabel = meta.applyLabel;
    context.searchQuery = this.searchQuery;
    context.totalCount = this.items.length;
    context.hasActor = Boolean(actor);
    context.actorName = actor?.name ?? null;

    context.hasUncommon = uncommonItems.length > 0;
    context.hasRare = rareItems.length > 0;
    context.allUncommonBlocked =
      context.hasUncommon && uncommonItems.every((i) => blockedSet.has(i.uuid));
    context.allRareBlocked =
      context.hasRare && rareItems.every((i) => blockedSet.has(i.uuid));
    context.blockedInCategoryCount = blockedInCategoryCount;

    context.items = filteredItems.map((item) => ({
      ...item,
      isSelected: item.uuid === this.selectedUuid,
      isBlocked: blockedSet.has(item.uuid),
      showRarity: item.rarity !== "common",
      rarityLabel: RARITY_LABELS[item.rarity] ?? item.rarity
    }));

    if (this.selectedDoc) {
      const selectedRarity = this.selectedDoc.system?.traits?.rarity ?? "common";
      const isSelectedBlocked = blockedSet.has(this.selectedUuid);
      const isLockedForPlayer = !game.user.isGM && isSelectedBlocked;

      context.selected = {
        uuid: this.selectedUuid,
        name: this.selectedDoc.name,
        img: this.selectedDoc.img || "icons/svg/mystery-man.svg",
        rarity: selectedRarity,
        rarityLabel: RARITY_LABELS[selectedRarity] ?? selectedRarity,
        showRarity: selectedRarity !== "common",
        isBlocked: isSelectedBlocked,
        isLockedForPlayer,
        canApply: Boolean(actor) && !isLockedForPlayer,
        stats: this.#extractStats(this.selectedDoc),
        description: this.enrichedDescription
      };
    } else {
      context.selected = null;
    }

    return context;
  }

  _onRender(context, options) {
    super._onRender(context, options);

    const meta = CATEGORY_META[this.category] ?? CATEGORY_META.ancestry;
    const titleEl = this.element?.querySelector(".window-title");
    if (titleEl) titleEl.textContent = meta.title;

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

  static async #onToggleBlockItem() {
    if (!game.user.isGM || !this.selectedUuid) return;

    const blockedSet = getBlockedSet();
    const name = this.selectedDoc?.name ?? "Элемент";

    if (blockedSet.has(this.selectedUuid)) {
      blockedSet.delete(this.selectedUuid);
      await saveBlockedSet(blockedSet);
      ui.notifications.info(`«${name}» снова доступно игрокам.`);
    } else {
      blockedSet.add(this.selectedUuid);
      await saveBlockedSet(blockedSet);
      ui.notifications.info(`«${name}» заблокировано для выбора игроками.`);
    }
  }

  static async #onToggleBlockRarity(event, target) {
    if (!game.user.isGM) return;

    const rarities = new Set((target.dataset.rarities ?? "").split(",").filter(Boolean));
    const matching = this.items.filter((i) => rarities.has(i.rarity));
    if (matching.length === 0) return;

    const blockedSet = getBlockedSet();
    const allAlreadyBlocked = matching.every((i) => blockedSet.has(i.uuid));

    for (const item of matching) {
      if (allAlreadyBlocked) blockedSet.delete(item.uuid);
      else blockedSet.add(item.uuid);
    }

    await saveBlockedSet(blockedSet);

    const actionText = allAlreadyBlocked ? "Разблокировано" : "Заблокировано";
    ui.notifications.info(`${actionText} вариантов: ${matching.length}.`);
  }

  static async #onUnblockCategory() {
    if (!game.user.isGM) return;

    const blockedSet = getBlockedSet();
    let count = 0;
    for (const item of this.items) {
      if (blockedSet.delete(item.uuid)) count += 1;
    }

    if (count > 0) {
      await saveBlockedSet(blockedSet);
      ui.notifications.info(`Сняты блокировки в категории (${count}).`);
    }
  }

  static async #onApplyItem() {
    if (!this.selectedDoc) return;

    if (!game.user.isGM && getBlockedSet().has(this.selectedUuid)) {
      ui.notifications.warn("Этот вариант заблокирован Мастером.");
      return;
    }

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

export function refreshCharGenPicker() {
  const app = foundry.applications.instances.get(PICKER_APP_ID);
  if (app) app.render();
}