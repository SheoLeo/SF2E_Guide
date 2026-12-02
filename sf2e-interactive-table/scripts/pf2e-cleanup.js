const MODULE_ID = "sf2e-interactive-table";
const SETTING_KEY = "pf2eCleanupBackup";

/**
 * Базовые компендиумы PF2e, которые нужны для работы механик 2-й редакции.
 * Их кнопка скрывать НЕ будет.
 */
const KEEP_PF2E_PACKS = new Set([
  "pf2e.actionspf2e",     // Базовые действия (Удар, Перемещение, Укрытие и др.)
  "pf2e.conditionitems",  // Состояния
  "pf2e.other-effects",   // Общие системные эффекты
  "pf2e.pf2e-macros"      // Системные макросы
]);

/** Регистрируем скрытую настройку мира для хранения бэкапа прав доступа */
export function registerCleanupSettings() {
  game.settings.register(MODULE_ID, SETTING_KEY, {
    name: "PF2e Cleanup Backup",
    scope: "world",
    config: false,
    type: Object,
    default: null
  });
}

/** Возвращает true, если очистка PF2e сейчас активна */
export function isPf2eHidden() {
  try {
    return Boolean(game.settings.get(MODULE_ID, SETTING_KEY));
  } catch {
    return false;
  }
}

/** Переключает режим очистки: скрывает или возвращает паки PF2e */
export async function togglePf2eCleanup() {
  if (!game.user.isGM) {
    ui.notifications.warn("Эта функция доступна только Мастеру.");
    return false;
  }

  if (game.system.id !== "pf2e") {
    ui.notifications.info("Мир уже запущен не на Pathfinder 2e — очистка не требуется.");
    return false;
  }

  const backup = game.settings.get(MODULE_ID, SETTING_KEY);

  if (backup) {
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Вернуть компендиумы PF2e?" },
      content: "<p>Восстановить исходную видимость паков <strong>Pathfinder 2e</strong> и настройки Браузера компендиумов?</p>",
      modal: true
    });
    if (!confirmed) return false;
    await restorePf2ePacks(backup);
    return true;
  }

  const targetPacks = getPf2ePacksToHide();
  if (targetPacks.length === 0) {
    ui.notifications.info("Не найдено лишних компендиумов PF2e для скрытия.");
    return false;
  }

  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: { title: "Скрыть контент Pathfinder 2e?" },
    content: `
      <p>Будет скрыто от игроков <strong>${targetPacks.length}</strong> компендиумов PF2e и отключена их загрузка в Браузере компендиумов.</p>
      <p><strong>Останутся доступными:</strong> базовые действия, состояния, системные эффекты и все паки Starfinder / пользовательские компендиумы.</p>
      <p><em>Настройки сохранятся — всё можно вернуть одной кнопкой.</em></p>
    `,
    modal: true
  });

  if (!confirmed) return false;

  await hidePf2ePacks(targetPacks);
  return true;
}

function getPf2ePacksToHide() {
  return [...game.packs].filter(
    (pack) => pack.metadata?.packageName === "pf2e" && !KEEP_PF2E_PACKS.has(pack.collection)
  );
}

async function hidePf2ePacks(targetPacks) {
  const coreConfig = foundry.utils.deepClone(
    game.settings.get("core", "compendiumConfiguration") ?? {}
  );

  const backup = {
    compendiums: {},
    browserPacks: null
  };

  // 1. Скрываем паки от игроков на вкладке «Компендиумы»
  for (const pack of targetPacks) {
    const id = pack.collection;
    const hadEntry = Object.prototype.hasOwnProperty.call(coreConfig, id);
    const current = coreConfig[id] ?? {};

    backup.compendiums[id] = {
      hadEntry,
      data: foundry.utils.deepClone(current)
    };

    coreConfig[id] = {
      ...current,
      ownership: {
        ...(current.ownership ?? pack.ownership ?? {}),
        PLAYER: "NONE",
        TRUSTED: "NONE"
      }
    };
  }

  await game.settings.set("core", "compendiumConfiguration", coreConfig);

  // 2. Отключаем те же паки в Браузере компендиумов PF2e (лупы на листе персонажа)
  let browserHiddenCount = 0;
  try {
    const rawBrowser = game.settings.get("pf2e", "compendiumBrowserPacks");
    const browserPacks = foundry.utils.deepClone(
      rawBrowser && Object.keys(rawBrowser).length > 0
        ? rawBrowser
        : game.pf2e?.compendiumBrowser?.settings ?? {}
    );

    if (browserPacks && Object.keys(browserPacks).length > 0) {
      backup.browserPacks = foundry.utils.deepClone(browserPacks);

      for (const tabEntries of Object.values(browserPacks)) {
        if (!tabEntries || typeof tabEntries !== "object") continue;
        for (const [packId, entry] of Object.entries(tabEntries)) {
          if (packId.startsWith("pf2e.") && !KEEP_PF2E_PACKS.has(packId) && entry?.load) {
            entry.load = false;
            browserHiddenCount += 1;
          }
        }
      }

      await game.settings.set("pf2e", "compendiumBrowserPacks", browserPacks);
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | Не удалось обновить Браузер компендиумов PF2e:`, err);
  }

  await game.settings.set(MODULE_ID, SETTING_KEY, backup);
  ui.compendium?.render();

  ui.notifications.info(
    `Режим Starfinder включён: скрыто ${targetPacks.length} паков PF2e (отключено в браузере: ${browserHiddenCount}).`
  );
}

async function restorePf2ePacks(backup) {
  const coreConfig = foundry.utils.deepClone(
    game.settings.get("core", "compendiumConfiguration") ?? {}
  );

  let restoredCount = 0;
  for (const [id, entry] of Object.entries(backup.compendiums ?? {})) {
    if (entry.hadEntry) {
      coreConfig[id] = foundry.utils.deepClone(entry.data);
    } else {
      delete coreConfig[id];
    }
    restoredCount += 1;
  }

  await game.settings.set("core", "compendiumConfiguration", coreConfig);

  if (backup.browserPacks) {
    try {
      await game.settings.set("pf2e", "compendiumBrowserPacks", backup.browserPacks);
    } catch (err) {
      console.warn(`${MODULE_ID} | Не удалось восстановить Браузер компендиумов PF2e:`, err);
    }
  }

  await game.settings.set(MODULE_ID, SETTING_KEY, null);
  ui.compendium?.render();

  ui.notifications.info(`Восстановлено ${restoredCount} компендиумов Pathfinder 2e.`);
}