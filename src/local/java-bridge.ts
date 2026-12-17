/* eslint-disable @typescript-eslint/no-explicit-any */
// JavaScript implementation of Frida's Java bridge for the simulated Android
// target. Classes and methods are backed by lab targets, not by a JVM.
import type { LabTarget } from "./target";
import {
  createJavaInstance,
  runJavaBaseMethod,
  type AndroidJavaState,
  type JavaClassDef,
  type JavaMethodDef,
} from "./targets";

type JObj = Record<string, any>;

interface BridgeMeta {
  wrappers: Map<string, JObj>;
  nextId: number;
  appThread?: JObj;
  activity?: JObj;
}

const metas = new WeakMap<AndroidJavaState, BridgeMeta>();

function getMeta(state: AndroidJavaState): BridgeMeta {
  let meta = metas.get(state);
  if (!meta) {
    meta = { wrappers: new Map(), nextId: 100 };
    metas.set(state, meta);
  }
  return meta;
}

function getState(target: LabTarget): AndroidJavaState | undefined {
  return target.javaState as AndroidJavaState | undefined;
}

const EXTRA_METHODS: Record<string, JavaMethodDef[]> = {
  "android.content.SharedPreferences": [
    { name: "getAll", signature: "getAll(): java.util.Map", returnType: "java.util.Map", argTypes: [] },
    { name: "contains", signature: "contains(java.lang.String): boolean", returnType: "boolean", argTypes: ["java.lang.String"] },
  ],
  "android.content.SharedPreferences$Editor": [
    { name: "putString", signature: "putString(java.lang.String, java.lang.String): android.content.SharedPreferences$Editor", returnType: "android.content.SharedPreferences$Editor", argTypes: ["java.lang.String", "java.lang.String"] },
    { name: "putBoolean", signature: "putBoolean(java.lang.String, boolean): android.content.SharedPreferences$Editor", returnType: "android.content.SharedPreferences$Editor", argTypes: ["java.lang.String", "boolean"] },
    { name: "commit", signature: "commit(): boolean", returnType: "boolean", argTypes: [] },
    { name: "apply", signature: "apply(): void", returnType: "void", argTypes: [] },
  ],
  "java.util.ArrayList": [
    { name: "get", signature: "get(int): java.lang.Object", returnType: "java.lang.Object", argTypes: ["int"] },
    { name: "clear", signature: "clear(): void", returnType: "void", argTypes: [] },
  ],
  "java.util.Map": [
    { name: "keySet", signature: "keySet(): java.util.Set", returnType: "java.util.Set", argTypes: [] },
  ],
};

const SHARED_PREFS: Record<string, Record<string, string | boolean>> = {
  fridalab_prefs: {
    license_key: "FRD-2026-FRIDA-LAB!",
    premium: true,
    first_run: false,
    install_source: "fridalab-web",
  },
  license_prefs: {
    serial: "FRD-0000-0000-0000-0000",
    trial_days_left: "0",
  },
};

function prefsFor(name: string): Record<string, string | boolean> {
  return SHARED_PREFS[name] ?? { last_check: String(Date.now()), status: "unlicensed" };
}

const ROOT_PATHS = new Set([
  "/system/app/Superuser.apk",
  "/sbin/su",
  "/system/bin/su",
  "/system/xbin/su",
  "/data/local/xbin/su",
  "/data/local/bin/su",
  "/system/sd/xbin/su",
  "/data/local/su",
  "/su/bin/su",
  "/system/bin/.ext/.su",
  "/system/usr/we-need-root/su-backup",
]);

function augmentClasses(state: AndroidJavaState): void {
  for (const [className, methods] of Object.entries(EXTRA_METHODS)) {
    const cls = state.classes.get(className);
    if (!cls) continue;
    for (const m of methods) {
      if (!cls.methods.some((x) => x.name === m.name)) cls.methods.push(m);
    }
  }
  if (!state.classes.has("android.content.SharedPreferences$Editor")) {
    state.classes.set("android.content.SharedPreferences$Editor", { name: "android.content.SharedPreferences$Editor", methods: EXTRA_METHODS["android.content.SharedPreferences$Editor"] });
  }
  if (!state.classes.has("java.security.SecureRandom")) {
    state.classes.set("java.security.SecureRandom", { name: "java.security.SecureRandom", methods: [] });
  }
  if (!state.classes.has("javax.net.ssl.KeyManager")) {
    state.classes.set("javax.net.ssl.KeyManager", { name: "javax.net.ssl.KeyManager", methods: [] });
  }
}

function findMethodOwner(state: AndroidJavaState, className: string, methodName: string): { className: string; method?: JavaMethodDef } {
  let current: string | undefined = className;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const cls = state.classes.get(current);
    if (!cls) return { className: current };
    const method = cls.methods.find((m) => m.name === methodName);
    if (method) return { className: current, method };
    current = cls.superClass;
  }
  return { className };
}

function classChain(state: AndroidJavaState, className: string): JavaClassDef[] {
  const out: JavaClassDef[] = [];
  let current: string | undefined = className;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const cls = state.classes.get(current);
    if (!cls) break;
    out.push(cls);
    current = cls.superClass;
  }
  if (!out.some((c) => c.name === "java.lang.Object")) {
    const objectClass = state.classes.get("java.lang.Object");
    if (objectClass) out.push(objectClass);
  }
  return out;
}

function asString(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const obj = value as JObj;
    if (typeof obj.__str === "string") return obj.__str;
    if (typeof obj.__path === "string") return obj.__path;
    if (obj.__class && typeof obj.toString === "function" && obj.toString !== Object.prototype.toString) {
      try {
        const s = obj.toString();
        if (s !== "[object Object]") return String(s);
      } catch {
        // fall through
      }
    }
    return `${obj.__class ?? "java.lang.Object"}@${(obj.__id ?? 0).toString(16)}`;
  }
  return String(value);
}

function javaObject(_target: LabTarget, state: AndroidJavaState, className: string, args: unknown[] = []): JObj {
  return (state.objectFactory ? state.objectFactory(className, args) : { __class: className, __id: 1 }) as JObj;
}

function setInternal(obj: JObj, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: false, configurable: true });
}

// ---------------------------------------------------------------------------
// Base behaviour of simulated framework classes
// ---------------------------------------------------------------------------

function handleBase(
  target: LabTarget,
  self: JObj | undefined,
  className: string,
  methodName: string,
  args: unknown[],
): { handled: boolean; value?: unknown } {
  const state = getState(target);
  if (!state) return { handled: false };
  const obj: JObj = self ?? {};
  const a = args;

  if (methodName === "getClass") {
    const name = String(obj.__class ?? "java.lang.Object");
    return {
      handled: true,
      value: { __class: "java.lang.Class", __name: name, getName: () => name, toString: () => `class ${name}` },
    };
  }

  if (methodName === "$init") {
    if (className === "java.io.File") {
      obj.__path = String(a[0] ?? "");
      return { handled: true, value: undefined };
    }
    if (className === "java.lang.StringBuilder") {
      obj.__str = a[0] !== undefined ? String(a[0]) : "";
      return { handled: true, value: undefined };
    }
    if (className === "java.util.ArrayList") {
      if (!Array.isArray(obj.__list)) setInternal(obj, "__list", []);
      return { handled: true, value: undefined };
    }
    if (className === "java.util.HashMap") {
      if (!(obj.__map instanceof Map)) setInternal(obj, "__map", new Map());
      return { handled: true, value: undefined };
    }
    if (className === "java.io.IOException") {
      throw new Error(String(a[0] ?? "java.io.IOException"));
    }
    if (className === "android.os.Bundle" || className === "java.lang.String") return { handled: true, value: undefined };
    return { handled: false };
  }

  switch (className) {
    case "android.util.Log":
      return { handled: true, value: asString(a[a.length - 1] ?? "").length };
    case "com.fridalab.securevault.MainActivity":
      if (methodName === "checkRoot") return { handled: true, value: false };
      break;
    case "com.fridalab.securevault.LicenseManager":
      if (methodName === "isPremium") return { handled: true, value: false };
      break;
    case "java.lang.Object":
      if (methodName === "getClass") {
        const name = String(obj.__class ?? "java.lang.Object");
        return {
          handled: true,
          value: { __class: "java.lang.Class", __name: name, getName: () => name, toString: () => `class ${name}` },
        };
      }
      if (methodName === "toString") return { handled: true, value: asString(obj) };
      if (methodName === "equals") return { handled: true, value: obj === a[0] || asString(obj) === asString(a[0]) };
      if (methodName === "hashCode") return { handled: true, value: Number(obj.__id ?? 1) };
      break;
    case "java.lang.Class":
      if (methodName === "getName") return { handled: true, value: String(obj.__name ?? obj.__class ?? "java.lang.Object") };
      break;
    case "java.lang.String":
      if (methodName === "equals") return { handled: true, value: (obj.__str ?? asString(obj)) === asString(a[0]) };
      if (methodName === "toString") return { handled: true, value: obj.__str ?? asString(obj) };
      break;
    case "java.lang.StringBuilder":
      if (methodName === "append") {
        obj.__str = String(obj.__str ?? "") + asString(a[0]);
        return { handled: true, value: obj };
      }
      if (methodName === "toString") return { handled: true, value: String(obj.__str ?? "") };
      break;
    case "java.util.ArrayList":
      if (methodName === "add") {
        if (!Array.isArray(obj.__list)) setInternal(obj, "__list", []);
        obj.__list.push(a[0]);
        return { handled: true, value: true };
      }
      if (methodName === "size") return { handled: true, value: Array.isArray(obj.__list) ? obj.__list.length : 0 };
      if (methodName === "get") return { handled: true, value: (obj.__list ?? [])[Number(a[0])] };
      if (methodName === "clear") {
        setInternal(obj, "__list", []);
        return { handled: true, value: undefined };
      }
      if (methodName === "toString") return { handled: true, value: `[${(obj.__list ?? []).map(asString).join(", ")}]` };
      break;
    case "java.io.File": {
      const path = String(obj.__path ?? "");
      if (methodName === "exists") {
        if (ROOT_PATHS.has(path)) return { handled: true, value: true };
        if (path.endsWith("/files") || path.endsWith("/shared_prefs") || path.endsWith(".xml") || path.endsWith(".key") || path.endsWith(".dat")) {
          return { handled: true, value: true };
        }
        return { handled: true, value: false };
      }
      if (methodName === "getAbsolutePath" || methodName === "toString") return { handled: true, value: path };
      if (methodName === "getParent") {
        const idx = path.lastIndexOf("/");
        return { handled: true, value: idx > 0 ? path.slice(0, idx) : "/" };
      }
      if (methodName === "getName") {
        const idx = path.lastIndexOf("/");
        return { handled: true, value: idx >= 0 ? path.slice(idx + 1) : path };
      }
      if (methodName === "listFiles") {
        if (path.endsWith("/shared_prefs")) {
          return { handled: true, value: [javaObject(target, state, "java.io.File", ["/data/user/0/com.fridalab.securevault/shared_prefs/fridalab_prefs.xml"]), javaObject(target, state, "java.io.File", ["/data/user/0/com.fridalab.securevault/shared_prefs/license_prefs.xml"])] };
        }
        return { handled: true, value: [] };
      }
      break;
    }
    case "android.app.ActivityThread":
    case "android.content.Context":
    case "android.app.Application": {
      const meta = getMeta(state);
      const context = (): JObj => contextObject(target, state);
      if (methodName === "currentActivityThread") {
        return { handled: true, value: activityThreadObject(target, state) };
      }
      if (methodName === "getApplication" || methodName === "getApplicationContext") {
        if (!meta) return { handled: false };
        return { handled: true, value: context() };
      }
      if (methodName === "getFilesDir") {
        return { handled: true, value: javaObject(target, state, "java.io.File", ["/data/user/0/com.fridalab.securevault/files"]) };
      }
      if (methodName === "getSharedPreferences") {
        return { handled: true, value: javaObject(target, state, "android.content.SharedPreferences", [String(a[0] ?? "default")]) };
      }
      break;
    }
    case "android.content.SharedPreferences": {
      const name = String(obj.__name ?? "fridalab_prefs");
      if (!obj.__values) setInternal(obj, "__values", prefsFor(name));
      const values = obj.__values as Record<string, unknown>;
      if (methodName === "getString") return { handled: true, value: values[String(a[0])] !== undefined ? String(values[String(a[0])]) : String(a[1] ?? "") };
      if (methodName === "getBoolean") return { handled: true, value: values[String(a[0])] !== undefined ? Boolean(values[String(a[0])]) : Boolean(a[1]) };
      if (methodName === "getAll") {
        const entries = Object.entries(values);
        return { handled: true, value: makeMap(target, state, entries) };
      }
      if (methodName === "contains") return { handled: true, value: Object.prototype.hasOwnProperty.call(values, String(a[0])) };
      if (methodName === "edit") {
        const editor: JObj = {
          __class: "android.content.SharedPreferences$Editor",
          putString: (k: unknown, v: unknown) => {
            values[String(k)] = String(v);
            return editor;
          },
          putBoolean: (k: unknown, v: unknown) => {
            values[String(k)] = Boolean(v);
            return editor;
          },
          commit: () => true,
          apply: () => undefined,
        };
        return { handled: true, value: editor };
      }
      break;
    }
    case "java.util.Map":
    case "java.util.HashMap": {
      const map = obj.__map instanceof Map ? obj.__map : new Map<string, unknown>();
      if (methodName === "entrySet") {
        return { handled: true, value: makeSet(target, state, Array.from(map.entries())) };
      }
      if (methodName === "get") return { handled: true, value: map.get(String(a[0])) };
      if (methodName === "put") {
        map.set(String(a[0]), a[1]);
        return { handled: true, value: undefined };
      }
      if (methodName === "size") return { handled: true, value: map.size };
      if (methodName === "keySet") {
        return { handled: true, value: makeSet(target, state, Array.from(map.keys()).map((k) => [k, k])) };
      }
      if (methodName === "toString") return { handled: true, value: `{${Array.from(map.entries()).map(([k, v]) => `${asString(k)}=${asString(v)}`).join(", ")}}` };
      break;
    }
    case "java.util.Set": {
      const entries: Array<[unknown, unknown]> = obj.__entries ?? [];
      if (methodName === "iterator") {
        const it: JObj = javaObject(target, state, "java.util.Iterator", []);
        setInternal(it, "__entries", entries);
        setInternal(it, "__index", 0);
        return { handled: true, value: it };
      }
      if (methodName === "size") return { handled: true, value: entries.length };
      break;
    }
    case "java.util.Iterator": {
      const entries: Array<[unknown, unknown]> = obj.__entries ?? [];
      const index = Number(obj.__index ?? 0);
      if (methodName === "hasNext") return { handled: true, value: index < entries.length };
      if (methodName === "next") {
        if (index >= entries.length) throw new Error("java.util.NoSuchElementException");
        const [k, v] = entries[index];
        setInternal(obj, "__index", index + 1);
        const entry: JObj = javaObject(target, state, "java.util.Map$Entry", []);
        setInternal(entry, "__key", k);
        setInternal(entry, "__value", v);
        return { handled: true, value: entry };
      }
      break;
    }
    case "java.util.Map$Entry":
      if (methodName === "getKey") return { handled: true, value: obj.__key };
      if (methodName === "getValue") return { handled: true, value: obj.__value };
      if (methodName === "toString") return { handled: true, value: `${asString(obj.__key)}=${asString(obj.__value)}` };
      break;
    case "javax.net.ssl.SSLContext": {
      if (methodName === "getInstance") {
        return { handled: true, value: javaObject(target, state, "javax.net.ssl.SSLContext", [String(a[0] ?? "TLS")]) };
      }
      if (methodName === "init") return { handled: true, value: undefined };
      break;
    }
    case "java.lang.Runtime": {
      if (methodName === "getRuntime") {
        const rt = javaObject(target, state, "java.lang.Runtime", []);
        return { handled: true, value: rt };
      }
      if (methodName === "exec") {
        const cmd = String(a[0] ?? "");
        if (cmd.includes("su") || cmd.includes("which")) throw new Error(`Cannot run program "${cmd}": error=2, No such file or directory`);
        return { handled: true, value: { __class: "java.lang.Process", toString: () => "java.lang.Process" } };
      }
      break;
    }
    default:
      break;
  }
  return { handled: false };
}

function makeMap(target: LabTarget, state: AndroidJavaState, entries: Array<[unknown, unknown]>): JObj {
  const map = new Map(entries);
  const obj = javaObject(target, state, "java.util.HashMap", []);
  Object.defineProperty(obj, "__map", { value: map, writable: true, configurable: true, enumerable: false });
  return obj;
}

function makeSet(target: LabTarget, state: AndroidJavaState, entries: Array<[unknown, unknown]>): JObj {
  const obj = { __class: "java.util.Set", __entries: entries } as JObj;
  const attachSet = state.classes.get("java.util.Set");
  if (attachSet) {
    for (const m of attachSet.methods) {
      if (m.isStatic || m.name === "$init") continue;
      Object.defineProperty(obj, m.name, {
        value: (...a: unknown[]) => runJavaBaseMethod(target, obj, "java.util.Set", m.name, a),
        writable: true, configurable: true, enumerable: false,
      });
    }
  }
  return obj;
}

function contextObject(target: LabTarget, state: AndroidJavaState): JObj {
  return javaObject(target, state, "android.app.Application", []);
}

function activityThreadObject(target: LabTarget, state: AndroidJavaState): JObj {
  const meta = getMeta(state);
  if (!meta.appThread) {
    meta.appThread = javaObject(target, state, "android.app.ActivityThread", []);
  }
  return meta.appThread;
}

function getMainActivity(target: LabTarget, state: AndroidJavaState): JObj {
  const meta = getMeta(state);
  if (!meta.activity) meta.activity = javaObject(target, state, "com.fridalab.securevault.MainActivity", []);
  return meta.activity;
}

// ---------------------------------------------------------------------------
// Object factory and class wrappers
// ---------------------------------------------------------------------------

function makeObject(target: LabTarget, state: AndroidJavaState, className: string, args: unknown[]): JObj {
  const obj: JObj = {};
  const meta = getMeta(state);
  Object.defineProperties(obj, {
    __class: { value: className, writable: true, enumerable: false, configurable: true },
    __id: { value: ++meta.nextId, writable: true, enumerable: false, configurable: true },
    __threadId: { value: target.pid, writable: true, enumerable: false, configurable: true },
  });
  if (className === "java.util.ArrayList") setInternal(obj, "__list", []);
  else if (className === "java.util.HashMap") setInternal(obj, "__map", new Map());
  else if (className === "java.lang.StringBuilder") setInternal(obj, "__str", "");
  else if (className === "java.lang.String") setInternal(obj, "__str", String(args[0] ?? ""));
  else if (className === "java.util.Set") setInternal(obj, "__entries", []);
  else if (className === "java.util.Iterator") {
    setInternal(obj, "__entries", []);
    setInternal(obj, "__index", 0);
  } else if (className === "android.content.SharedPreferences") {
    setInternal(obj, "__name", String(args[0] ?? "default"));
    setInternal(obj, "__values", prefsFor(String(args[0] ?? "default")));
  } else if (className === "java.lang.Class") {
    setInternal(obj, "__name", "java.lang.Object");
  } else if (className === "java.io.File") {
    setInternal(obj, "__path", String(args[0] ?? ""));
  }

  // Attach all non-static methods from the class hierarchy (concrete first).
  for (const cls of classChain(state, className)) {
    for (const m of cls.methods) {
      if (m.isStatic || m.name === "$init" || m.name === "$new") continue;
      if (Object.prototype.hasOwnProperty.call(obj, m.name)) continue;
      Object.defineProperty(obj, m.name, {
        value: (...a: unknown[]) => runJavaBaseMethod(target, obj, cls.name, m.name, a),
        writable: true,
        enumerable: false,
        configurable: true,
      });
    }
  }
  // Always provide a toString fallback for Java objects.
  if (!Object.prototype.hasOwnProperty.call(obj, "toString")) {
    Object.defineProperty(obj, "toString", {
      value: () => asString(obj),
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }

  // Run instance constructor if the class has one.
  const owner = findMethodOwner(state, className, "$init");
  if (owner.method && !owner.method.isStatic) {
    runJavaBaseMethod(target, obj, owner.className, "$init", args);
  }
  return obj;
}

function makeMethodProxy(target: LabTarget, state: AndroidJavaState, accessedClass: string, methodName: string): JObj {
  const fn = function (this: unknown, ...args: unknown[]): unknown {
    const owner = findMethodOwner(state, accessedClass, methodName);
    const recv = this && typeof this === "object" && "__class" in (this as object) && !("$className" in (this as object))
      ? (this as JObj)
      : undefined;
    if (recv) {
      return runJavaBaseMethod(target, recv, owner.className, methodName, args);
    }
    const instance = owner.method?.isStatic ? undefined : getOrCreateDefaultInstance(target, state, accessedClass);
    return runJavaBaseMethod(target, instance, owner.className, methodName, args);
  } as JObj;
  Object.defineProperty(fn, "implementation", {
    enumerable: true,
    configurable: true,
    get: () => {
      const list = state.hooks.get(`${accessedClass}.${methodName}`);
      return list && list.length > 0 ? list[list.length - 1].fn : fn;
    },
    set: (impl: (...a: unknown[]) => unknown) => {
      const key = `${accessedClass}.${methodName}`;
      const list = state.hooks.get(key) ?? [];
      list.push({ owner: currentOwner, fn: impl });
      state.hooks.set(key, list);
    },
  });
  Object.defineProperty(fn, "overload", {
    enumerable: true,
    value: (..._types: unknown[]) => fn,
  });
  Object.defineProperty(fn, "methodName", { value: methodName, enumerable: false });
  return fn;
}

function getOrCreateDefaultInstance(target: LabTarget, state: AndroidJavaState, className: string): JObj {
  if (className === "com.fridalab.securevault.MainActivity") return getMainActivity(target, state);
  if (className === "android.app.ActivityThread") return activityThreadObject(target, state);
  return javaObject(target, state, className, []);
}

function getClassWrapper(target: LabTarget, state: AndroidJavaState, className: string): JObj {
  const meta = getMeta(state);
  const cached = meta.wrappers.get(className);
  if (cached) return cached;
  // The wrapper is a callable function so both `Cls.$new(...)` and
  // `new Cls(...)` work (reFrida's SharedPreferences template uses `new File(...)`).
  const base = function (this: unknown, ...args: unknown[]) {
    return javaObject(target, state, className, args);
  } as unknown as JObj;
  base.$className = className;
  base.$new = (...args: unknown[]) => javaObject(target, state, className, args);
  base.$alloc = () => javaObject(target, state, className, []);
  const wrapper = new Proxy(base, {
    get(t, prop, receiver) {
      if (typeof prop !== "string") return Reflect.get(t, prop, receiver);
      if (prop in t) return Reflect.get(t, prop, receiver);
      // Static fields (Build.TAGS, etc.) from this class and its superclasses.
      for (const cls of classChain(state, className)) {
        const fields = state.staticFields?.get(cls.name);
        if (fields && prop in fields) return fields[prop];
        const classDef = state.classes.get(cls.name);
        if (classDef?.fields && prop in classDef.fields) {
          if (!fields) {
            const created: Record<string, { value: unknown }> = {};
            for (const [k, v] of Object.entries(classDef.fields)) created[k] = { value: v };
            state.staticFields?.set(cls.name, created);
          }
          return state.staticFields?.get(cls.name)?.[prop];
        }
      }
      if (prop === "$ownMethods" || prop === "$methods") {
        const names = new Set<string>();
        for (const cls of classChain(state, className)) for (const m of cls.methods) if (m.name !== "$init") names.add(m.name);
        return Array.from(names);
      }
      if (prop === "class") return getClassWrapper(target, state, className);
      // Synthesize a hookable method proxy for any other property.
      return makeMethodProxy(target, state, className, prop);
    },
  });
  meta.wrappers.set(className, wrapper);
  return wrapper;
}

let currentOwner = "script";

/** Build the `Java` object seen by scripts attached to `target`. */
export function createJavaApi(target: LabTarget, owner: string): Record<string, unknown> {
  const state = getState(target);
  const available = Boolean(state);
  currentOwner = owner;
  if (state) ensureBridge(target, state);
  const requireState = (): AndroidJavaState => {
    if (!state) throw new Error("Java runtime is not available in this process");
    return state;
  };
  const choose = (className: string, callbacks: { onMatch?: (instance: JObj) => void; onComplete?: () => void }): void => {
    const s = requireState();
    try {
      if (className === "android.app.ActivityThread") {
        callbacks.onMatch?.(activityThreadObject(target, s));
      } else if (className === "com.fridalab.securevault.MainActivity" || className === "android.app.Activity") {
        callbacks.onMatch?.(getMainActivity(target, s));
      } else if (s.classes.has(className)) {
        callbacks.onMatch?.(javaObject(target, s, className, []));
      }
    } finally {
      callbacks.onComplete?.();
    }
  };
  const api: Record<string, unknown> = {
    available,
    androidVersion: "15",
    perform(fn: () => void): void {
      requireState();
      fn();
    },
    performNow(fn: () => void): void {
      requireState();
      fn();
    },
    use(name: string): JObj {
      const s = requireState();
      if (!s.classes.has(name)) throw new Error(`java.lang.ClassNotFoundException: ${name}`);
      return getClassWrapper(target, s, name);
    },
    registerClass(spec: JObj): JObj {
      const s = requireState();
      const name = String(spec.name ?? "com.frida.GeneratedClass");
      const superClass = (spec.superClass && spec.superClass.$className) || "java.lang.Object";
      const methods: JavaMethodDef[] = [];
      const specMethods = (spec.methods ?? {}) as Record<string, (...a: unknown[]) => unknown>;
      for (const [methodName, impl] of Object.entries(specMethods)) {
        methods.push({
          name: methodName,
          signature: `${methodName}(): java.lang.Object`,
          returnType: "java.lang.Object",
          argTypes: [],
          implementation: (_self: unknown, ...a: unknown[]) => impl(...a),
        });
      }
      s.classes.set(name, { name, superClass, methods });
      const meta = getMeta(s);
      meta.wrappers.delete(name);
      return getClassWrapper(target, s, name);
    },
    choose,
    chooseSync(className: string): JObj[] {
      const out: JObj[] = [];
      choose(className, { onMatch: (inst) => out.push(inst) });
      return out;
    },
    enumerateLoadedClasses(callbacks: { onMatch?: (name: string) => void; onComplete?: () => void }): void {
      const s = requireState();
      for (const name of s.classes.keys()) callbacks.onMatch?.(name);
      callbacks.onComplete?.();
    },
  };
  return api;
}

/** Attach the base behaviour and object factories to a target's Java state. */
export function ensureBridge(target: LabTarget, state: AndroidJavaState): AndroidJavaState {
  if (state.baseImpl && state.objectFactory) return state;
  augmentClasses(state);
  state.baseImpl = (t, self, className, methodName, args) => handleBase(t, self as JObj | undefined, className, methodName, args);
  state.objectFactory = (className, args) => makeObject(target, state, className, args);
  state.classWrapperFactory = (className) => getClassWrapper(target, state, className);
  // Keep owner bookkeeping local to this state.
  const meta = getMeta(state) as BridgeMeta & { owner?: string };
  meta.owner = currentOwner;
  return state;
}

/** Remove Java hooks installed by a script. */
export function removeJavaHooks(target: LabTarget, owner: string): void {
  const state = getState(target);
  if (!state) return;
  for (const [key, list] of state.hooks) {
    const kept = list.filter((h) => h.owner !== owner);
    if (kept.length === 0) state.hooks.delete(key);
    else state.hooks.set(key, kept);
  }
}

/** Ensure a script's owner is used for hooks set via `Java.use(...)`. */
export function withJavaOwner<T>(owner: string, fn: () => T): T {
  const prev = currentOwner;
  currentOwner = owner;
  try {
    return fn();
  } finally {
    currentOwner = prev;
  }
}

export { createJavaInstance, SHARED_PREFS };
