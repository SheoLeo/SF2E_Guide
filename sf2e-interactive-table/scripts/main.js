import { openCharGenGuide, refreshCharGenGuide } from "./chargen-guide.js";
import { isPf2eHidden, registerCleanupSettings, togglePf2eCleanup } from "./pf2e-cleanup.js";
import { registerPickerSettings } from "./chargen-picker.js";

const MODULE_ID = "sf2e-interactive-table";
const APP_ID = "sf2e-interactive-table-app";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

class InteractiveTableApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["sf2e-interactive-table"],
    tag: "section",
    window: {
      title: "Интерактивный стол",
      icon: "fa-solid fa-display",
      resizable: true
    },
    position: {
      width: 820,
      height: 520
    },
    actions: {
      openSheet: InteractiveTableApp.#onOpenSheet,
      pingParty: InteractiveTableApp.#onPingParty,
      openCharGen: InteractiveTableApp.#onOpenCharGen,
      toggleCleanup: InteractiveTableApp.#onToggleCleanup
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/table.hbs`
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);

    let characters = game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner);
    if (characters.length === 0) {
      characters = game.actors.filter((a) => a.type === "character");
    }

    context.systemId = game.system.id.toUpperCase();
    context.sceneName = canvas.scene?.name ?? "Сцена не активна";
    context.isGM = game.user.isGM;
    context.isPF2eSystem = game.system.id === "pf2e";
    context.isPf2eHidden = isPf2eHidden();

    context.party = characters.map((actor) => {
      const hp = actor.system?.attributes?.hp ?? { value: 0, max: 1 };
      const hpMax = Math.max(hp.max || 1, 1);
      const hpPercent = Math.clamp(Math.round((hp.value / hpMax) * 100), 0, 100);

      return {
        id: actor.id,
        name: actor.name,
        img: actor.img,
        level: actor.system?.details?.level?.value ?? 1,
        hpValue: hp.value ?? 0,
        hpMax: hp.max ?? 0,
        hpPercent,
        ac: actor.system?.attributes?.ac?.value ?? "—",
        heroPoints: actor.system?.resources?.heroPoints?.value ?? 0
      };
    });

    return context;
  }

  static #onOpenSheet(event, target) {
    const actorId = target.dataset.actorId;
    const actor = game.actors.get(actorId);
    if (actor) actor.sheet.render(true);
  }

  static async #onPingParty() {
    await ChatMessage.create({
      content: `<strong>[Интерактивный стол]</strong> Внимание, отряд! Активная сцена: <em>${canvas.scene?.name ?? "не выбрана"}</em>.`
    });
  }

  static #onOpenCharGen() {
    openCharGenGuide();
  }

  static async #onToggleCleanup() {
    const changed = await togglePf2eCleanup();
    if (changed) this.render();
  }
}

/* --- Хуки Foundry VTT v14 --- */

Hooks.once("init", () => {
  registerCleanupSettings();
  registerPickerSettings();
});

Hooks.once("ready", () => {
  console.log(`${MODULE_ID} | Интерактивный стол готов к работе (Foundry v${game.version})`);
});

Hooks.on("getSceneControlButtons", (controls) => {
  if (!controls.tokens) return;

  controls.tokens.tools.interactiveTable = {
    name: "interactiveTable",
    title: "Открыть интерактивный стол",
    icon: "fa-solid fa-display",
    order: Object.keys(controls.tokens.tools).length,
    button: true,
    onChange: () => {
      const existing = foundry.applications.instances.get(APP_ID);
      if (existing) existing.close();
      else new InteractiveTableApp().render({ force: true });
    }
  };
});

Hooks.on("updateActor", (actor) => {
  if (actor.type !== "character") return;
  const app = foundry.applications.instances.get(APP_ID);
  if (app) app.render();
  refreshCharGenGuide(actor);
});

Hooks.on("createActor", (actor) => {
  if (actor.type !== "character") return;
  const app = foundry.applications.instances.get(APP_ID);
  if (app) app.render();
  refreshCharGenGuide();
});

Hooks.on("deleteActor", (actor) => {
  if (actor.type !== "character") return;
  const app = foundry.applications.instances.get(APP_ID);
  if (app) app.render();
  refreshCharGenGuide();
});

for (const hookName of ["createItem", "updateItem", "deleteItem"]) {
  Hooks.on(hookName, (item) => {
    const parent = item.parent;
    if (parent?.documentName === "Actor" && parent.type === "character") {
      refreshCharGenGuide(parent);
    }
  });
}