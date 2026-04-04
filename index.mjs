#!/usr/bin/env node
import React, { useState, useEffect } from "react";
import { render, Box, Text, useInput, useApp } from "ink";
import TextInput from "ink-text-input";
import fs from "fs";
import path from "path";
import os from "os";

const GLOBAL_SETTINGS = path.join(os.homedir(), ".claude", "settings.json");
const LOCAL_SETTINGS = path.join(process.cwd(), ".claude", "settings.json");
const LOCAL_SETTINGS_LOCAL = path.join(
  process.cwd(),
  ".claude",
  "settings.local.json"
);

function readSettings(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return {};
  }
}

function writeSettings(filePath, settings) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(settings, null, 2) + "\n");
}

const e = React.createElement;

// ── Scope Picker ──

function ScopeScreen() {
  const { exit } = useApp();
  const [selected, setSelected] = useState(0);

  const options = [
    {
      label: "Global",
      desc: `~/.claude/settings.json ${fs.existsSync(GLOBAL_SETTINGS) ? "(exists)" : "(will create)"}`,
      value: "global",
      file: GLOBAL_SETTINGS,
    },
    {
      label: "Project",
      desc: `.claude/settings.json ${fs.existsSync(LOCAL_SETTINGS) ? "(exists)" : "(will create)"}`,
      value: "local",
      file: LOCAL_SETTINGS,
    },
    {
      label: "Project (local)",
      desc: `.claude/settings.local.json ${fs.existsSync(LOCAL_SETTINGS_LOCAL) ? "(exists)" : "(will create)"}`,
      value: "local-local",
      file: LOCAL_SETTINGS_LOCAL,
    },
  ];

  useInput((input, key) => {
    if (key.upArrow || input === "k")
      setSelected((s) => (s - 1 + options.length) % options.length);
    if (key.downArrow || input === "j")
      setSelected((s) => (s + 1) % options.length);
    if (key.return) {
      const opt = options[selected];
      startMainApp(opt.value, opt.file);
    }
    if (input === "q" || key.escape) exit();
  });

  return e(
    Box,
    { flexDirection: "column" },
    e(
      Box,
      { marginBottom: 1, flexDirection: "column" },
      e(Text, { bold: true, color: "cyan" }, "\u2588\u2588\u2588 spinnerverb"),
      e(Text, { dimColor: true }, "Choose which settings file to edit")
    ),
    ...options.map((opt, i) =>
      e(
        Box,
        { key: opt.value },
        e(
          Text,
          { color: i === selected ? "cyan" : undefined, bold: i === selected },
          `${i === selected ? "\u25b6 " : "  "}${opt.label}`
        ),
        e(Text, { dimColor: true }, `  ${opt.desc}`)
      )
    ),
    e(
      Box,
      { marginTop: 1 },
      e(
        Text,
        { dimColor: true },
        "\u2191\u2193/jk navigate  enter select  q quit"
      )
    )
  );
}

// ── Main Editor ──

const SCREEN_MAIN = "main";
const SCREEN_ADD = "add";
const SCREEN_CONFIRM_DELETE = "confirm_delete";
const SCREEN_CONFIRM_CLEAR = "confirm_clear";

function MainApp({ scope, filePath }) {
  const { exit } = useApp();
  const [settings, setSettings] = useState(() => readSettings(filePath));
  const [screen, setScreen] = useState(SCREEN_MAIN);
  const [cursor, setCursor] = useState(0);
  const [newVerb, setNewVerb] = useState("");
  const [deleteIdx, setDeleteIdx] = useState(-1);
  const [saved, setSaved] = useState(false);
  const [editIdx, setEditIdx] = useState(-1);
  const [editValue, setEditValue] = useState("");

  const sv = settings.spinnerVerbs || null;
  const mode = sv?.mode || "append";
  const verbs = sv?.verbs || [];

  function persist(newSettings) {
    setSettings(newSettings);
    writeSettings(filePath, newSettings);
    setSaved(true);
  }

  function updateSpinnerVerbs(newMode, newVerbs) {
    const updated = { ...settings };
    if (newVerbs.length === 0 && newMode === "append") {
      delete updated.spinnerVerbs;
    } else {
      updated.spinnerVerbs = { mode: newMode, verbs: newVerbs };
    }
    persist(updated);
  }

  // Clear saved indicator after delay
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1500);
    return () => clearTimeout(t);
  }, [saved]);

  // Clamp cursor when items change
  const itemCount = getItems(mode, verbs).length;
  useEffect(() => {
    if (cursor >= itemCount) setCursor(Math.max(0, itemCount - 1));
  }, [itemCount]);

  // Single useInput for all screens
  useInput(
    (input, key) => {
      if (screen === SCREEN_MAIN) {
        const items = getItems(mode, verbs);
        if (key.upArrow || input === "k") {
          setCursor((c) => {
            let next = (c - 1 + items.length) % items.length;
            while (items[next]?.type === "separator")
              next = (next - 1 + items.length) % items.length;
            return next;
          });
        }
        if (key.downArrow || input === "j") {
          setCursor((c) => {
            let next = (c + 1) % items.length;
            while (items[next]?.type === "separator")
              next = (next + 1) % items.length;
            return next;
          });
        }
        if (key.return || input === " ") {
          const item = items[cursor];
          if (!item) return;
          if (item.type === "toggle") {
            const newMode = mode === "append" ? "replace" : "append";
            updateSpinnerVerbs(newMode, verbs);
          }
          if (item.type === "add") {
            setNewVerb("");
            setEditIdx(-1);
            setScreen(SCREEN_ADD);
          }
          if (item.type === "clear") setScreen(SCREEN_CONFIRM_CLEAR);
          if (item.type === "verb") {
            setEditIdx(item.index);
            setEditValue(item.label);
            setScreen(SCREEN_ADD);
          }
        }
        if (input === "d" || key.delete) {
          const item = items[cursor];
          if (item?.type === "verb") {
            setDeleteIdx(item.index);
            setScreen(SCREEN_CONFIRM_DELETE);
          }
        }
        if (input === "q" || key.escape) exit();
        return;
      }

      if (screen === SCREEN_ADD) {
        if (key.escape) {
          setEditIdx(-1);
          setEditValue("");
          setNewVerb("");
          setScreen(SCREEN_MAIN);
        }
        return;
      }

      if (screen === SCREEN_CONFIRM_DELETE) {
        if (input === "y" || input === "Y") {
          const newVerbs = verbs.filter((_, i) => i !== deleteIdx);
          updateSpinnerVerbs(mode, newVerbs);
          setScreen(SCREEN_MAIN);
        }
        if (input === "n" || input === "N" || key.escape)
          setScreen(SCREEN_MAIN);
        return;
      }

      if (screen === SCREEN_CONFIRM_CLEAR) {
        if (input === "y" || input === "Y") {
          updateSpinnerVerbs(mode, []);
          setCursor(0);
          setScreen(SCREEN_MAIN);
        }
        if (input === "n" || input === "N" || key.escape)
          setScreen(SCREEN_MAIN);
        return;
      }
    },
    { isActive: screen !== SCREEN_ADD || true }
  );

  // Header
  const scopeLabel =
    scope === "global" ? "Global (~/.claude)" : "Project (./.claude)";
  const header = e(
    Box,
    { flexDirection: "column", marginBottom: 1 },
    e(Text, { bold: true, color: "cyan" }, "\u2588\u2588\u2588 spinnerverb"),
    e(Text, { dimColor: true }, `Scope: ${scopeLabel}  \u2502  ${filePath}`)
  );

  // ── Render: Add / Edit ──
  if (screen === SCREEN_ADD) {
    const isEdit = editIdx >= 0;
    return e(
      Box,
      { flexDirection: "column" },
      header,
      e(
        Text,
        { bold: true },
        isEdit ? `Edit verb (was "${verbs[editIdx]}"):` : "Enter new verb:"
      ),
      e(
        Box,
        null,
        e(Text, null, "> "),
        e(TextInput, {
          value: isEdit ? editValue : newVerb,
          onChange: isEdit ? setEditValue : setNewVerb,
          onSubmit: (val) => {
            const trimmed = val.trim();
            if (trimmed) {
              const newVerbs = [...verbs];
              if (isEdit) {
                newVerbs[editIdx] = trimmed;
              } else {
                newVerbs.push(trimmed);
              }
              updateSpinnerVerbs(mode, newVerbs);
            }
            setEditIdx(-1);
            setEditValue("");
            setNewVerb("");
            setScreen(SCREEN_MAIN);
          },
        })
      ),
      e(
        Box,
        { marginTop: 1 },
        e(Text, { dimColor: true }, "enter confirm  esc cancel")
      )
    );
  }

  // ── Render: Confirm delete ──
  if (screen === SCREEN_CONFIRM_DELETE) {
    return e(
      Box,
      { flexDirection: "column" },
      header,
      e(
        Text,
        { color: "yellow" },
        `Delete "${verbs[deleteIdx]}"? (y/n)`
      )
    );
  }

  // ── Render: Confirm clear ──
  if (screen === SCREEN_CONFIRM_CLEAR) {
    return e(
      Box,
      { flexDirection: "column" },
      header,
      e(
        Text,
        { color: "red" },
        `Remove all ${verbs.length} custom verbs? (y/n)`
      )
    );
  }

  // ── Render: Main ──
  const items = getItems(mode, verbs);

  return e(
    Box,
    { flexDirection: "column" },
    header,

    // Mode info box
    e(
      Box,
      {
        borderStyle: "round",
        borderColor: mode === "replace" ? "yellow" : "green",
        paddingX: 1,
        marginBottom: 1,
      },
      mode === "append"
        ? e(
            Text,
            null,
            e(Text, { color: "green", bold: true }, "APPEND"),
            e(
              Text,
              null,
              " \u2014 your verbs are added alongside the defaults"
            )
          )
        : e(
            Text,
            null,
            e(Text, { color: "yellow", bold: true }, "REPLACE"),
            e(
              Text,
              null,
              " \u2014 only your verbs are used, defaults are hidden"
            )
          )
    ),

    // Menu items
    ...items.map((item, i) => {
      if (item.type === "separator")
        return e(Text, { key: `sep-${i}`, dimColor: true }, "  \u2500\u2500\u2500");
      const sel = i === cursor;
      const pointer = sel ? "\u25b6 " : "  ";
      let color = undefined;
      if (item.type === "add") color = "green";
      if (item.type === "clear") color = "red";
      if (item.type === "toggle") color = "cyan";
      return e(
        Text,
        { key: `item-${i}`, bold: sel, color: sel ? color || "cyan" : color },
        `${pointer}${item.label}`
      );
    }),

    // Footer
    e(
      Box,
      { marginTop: 1, flexDirection: "column" },
      saved ? e(Text, { color: "green" }, "\u2713 Saved!") : null,
      e(
        Text,
        { dimColor: true },
        "\u2191\u2193/jk navigate  enter select/edit  d delete  q quit"
      )
    )
  );
}

function getItems(mode, verbs) {
  const menuItems = [
    { type: "toggle", label: `Mode: ${mode}` },
    { type: "separator" },
    ...verbs.map((v, i) => ({ type: "verb", label: v, index: i })),
    { type: "separator" },
    { type: "add", label: "+ Add verb" },
    { type: "clear", label: "Clear all verbs" },
  ];

  if (verbs.length === 0) {
    return menuItems.filter(
      (m) => m.type !== "separator" && m.type !== "clear"
    );
  }
  return menuItems;
}

// ── Entrypoint ──

let activeInstance = null;

function startMainApp(scope, filePath) {
  if (activeInstance) activeInstance.unmount();
  activeInstance = render(e(MainApp, { scope, filePath }));
}

activeInstance = render(e(ScopeScreen));
