const DEFAULT_OPTIONS = {
  compact: true,
  removeComments: true,
  renameVars: true,
  numbers: true,
  hexStrings: true,
  base64Strings: false,
  splitStrings: false,
  stringArray: true,
  rotateArray: true,
  booleans: true,
  props: true,
  deadCode: true,
  opaque: true,
  antiHook: true,
  runtimeNames: true,
  variableProxy: false,
  controlFlowFlattening: false,
  seed: "",
  intensity: 5,
  vmObfuscation: false,
};

const RESERVED = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "let", "new", "null", "return", "static", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "yield", "enum", "await", "implements", "package", "protected", "interface", "private", "public", "arguments", "eval", "undefined", "NaN", "Infinity",
]);

const GLOBALS = new Set([
  "console", "window", "document", "globalThis", "process", "Math", "JSON", "Array", "Object", "String", "Number", "Boolean", "Date", "RegExp", "Promise", "Set", "Map", "WeakMap", "WeakSet", "Symbol", "Function", "Reflect", "Error", "TypeError", "Intl", "BigInt", "URL", "URLSearchParams", "localStorage", "sessionStorage", "navigator", "location", "history", "crypto", "performance",
]);

function hasBabel() {
  return typeof Babel !== "undefined" && Babel && typeof Babel.transform === "function";
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function seedToInt(seed) {
  const text = String(seed ?? "").trim();
  if (!text) return (Date.now() ^ ((Math.random() * 0x7fffffff) | 0)) >>> 0;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rngFactory(seed) {
  let state = seed >>> 0;
  return function () {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randChoice(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function randomIdent(rng, len = 8) {
  const first = "_$abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const rest = first + "0123456789";
  let name = randChoice(rng, first);
  for (let i = 1; i < len; i++) {
    name += randChoice(rng, rest);
  }
  return name;
}

function isSimpleIdentifier(name) {
  return /^[A-Za-z_$][\w$]*$/.test(name);
}

function textToBinaryString(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = "";
  for (const byte of bytes) {
    // Transforma o byte em binário com 8 dígitos preenchidos com zeros à esquerda
    binary += byte.toString(2).padStart(8, '0');
  }
  return binary;
}


function binaryStringToText(binary) {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function base64EncodeUnicode(value) {
  return btoa(textToBinaryString(value));
}

function base64DecodeUnicode(value) {
  const raw = atob(value);
  return binaryStringToText(raw);
}

function stringToHexLiteral(value) {
  let text = String(value);
  let raw = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    raw += cp <= 0xff ? `\\x${cp.toString(16).padStart(2, "0")}` : `\\u${cp.toString(16).padStart(4, "0")}`;
  }
  return `"${raw}"`;
}

function parseExpression(code) {
  if (!hasBabel()) {
    throw new Error("Babel Standalone não foi encontrado. Adicione @babel/standalone antes deste arquivo.");
  }
  const ast = Babel.transform(`(${code})`, {
    ast: true,
    code: false,
    plugins: [],
    sourceType: "script",
  }).ast;
  return ast.program.body[0].expression;
}

function parseStatements(code) {
  if (!hasBabel()) {
    throw new Error("Babel Standalone não foi encontrado. Adicione @babel/standalone antes deste arquivo.");
  }
  const ast = Babel.transform(String(code ?? ""), {
    ast: true,
    code: false,
    plugins: [],
    sourceType: "script",
  }).ast;
  return ast.program.body;
}

function intToExpression(value, rng, intensity) {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return String(value);
  const abs = Math.abs(num);
  if (abs === 0) return "(1-1)";
  if (abs === 1) return num < 0 ? "(0-1)" : "(2-1)";

  if (abs < 6) {
    const a = Math.max(1, abs - 1);
    const b = abs - a;
    return num < 0 ? `-(${a}+${b})` : `(${a}+${b})`;
  }

  const parts = [];
  let remaining = abs;
  const count = clamp(2 + Math.floor(intensity / 2), 2, 6);
  for (let i = 0; i < count - 1 && remaining > 1; i++) {
    const take = Math.max(1, Math.min(remaining - 1, Math.floor(remaining * rng())));
    parts.push(take);
    remaining -= take;
  }
  parts.push(remaining);
  const expr = parts.map((v, index) => (index === 0 ? String(v) : `+${v}`)).join("");
  return num < 0 ? `-(${expr})` : `(${expr})`;
}

function splitStringLiteral(text, parts, t) {
  const raw = String(text);
  if (raw.length < 6) return null;
  const n = Math.max(2, parts | 0);
  const size = Math.max(1, Math.ceil(raw.length / n));
  const nodes = [];
  for (let i = 0; i < raw.length; i += size) {
    nodes.push(t.stringLiteral(raw.slice(i, i + size)));
  }
  if (!nodes.length) return null;
  return nodes.reduce((acc, node) => (acc ? t.binaryExpression("+", acc, node) : node), null);
}

function buildDeadCodeCode(rng) {
  const a = Math.floor(rng() * 1000) + 1;
  const b = Math.floor(rng() * 1000) + 1;
  const x = randomIdent(rng, 6);
  const y = randomIdent(rng, 6);
  return `(()=>{const ${x}=${a};if(((${a}^${a})===0)&&!1){console.log(${x});}const ${y}=${b};if(((${b}%2)===1)&&(${b}%2===0)){console.log(${y});}})();`;
}

function buildOpaquePredicateCode(rng) {
  const n = Math.floor(rng() * 1000) + 1;
  const m = n + Math.floor(rng() * 7) + 1;
  return `if(((${n}^${n})===0)&&(${m}>${n})){}`;
}

function buildHookGuardCode() {
  return `(()=>{try{const p=Function.prototype.toString;Object.defineProperty(Function.prototype,"toString",{value:function(){return p.call(this)}})}catch(_){}})();`;
}

function buildStringArrayRuntimeCode(strings, opts, rng) {
  if (!strings.length) return "";

  const arrayName = opts.runtimeNames ? randomIdent(rng, 7) : "__s";
  const getterName = opts.runtimeNames ? randomIdent(rng, 7) : "__g";
  const cacheName = opts.runtimeNames ? randomIdent(rng, 7) : "__c";
  const keyName = opts.runtimeNames ? randomIdent(rng, 7) : "__k";

  const key = `${Math.floor(rng() * 0x7fffffff).toString(36)}${Math.floor(rng() * 0x7fffffff).toString(36)}`;
  const shift = opts.rotateArray ? Math.floor(rng() * 5) + 1 : 0;
  const encoded = strings.map((s) => JSON.stringify(base64EncodeUnicode(s))).join(",");

  return [
    `var ${arrayName}=[${encoded}]`,
    shift ? `(function(a){for(var i=0;i<${shift};i++)a.push(a.shift())})(${arrayName})` : "",
    `var ${keyName}=${JSON.stringify(key)}`,
    `var ${cacheName}=[]`,
    `function ${getterName}(i){if(i in ${cacheName})return ${cacheName}[i];var d=(function(t,k){var o="";for(var j=0;j<t.length;j++){o+=String.fromCharCode(t.charCodeAt(j)^k.charCodeAt(j%k.length));}var bytes=new Uint8Array(o.length);for(var z=0;z<o.length;z++)bytes[z]=o.charCodeAt(z);return new TextDecoder().decode(bytes);})(${arrayName}[i],${keyName});${cacheName}[i]=d;return d;}`,
    `function __s(i){return ${getterName}(i)}`,
  ].filter(Boolean).join(";") + ";";
}

function shouldRenameBinding(binding) {
  if (!binding || !binding.identifier) return false;
  const name = binding.identifier.name;
  
  // Mantém as suas checagens básicas de segurança
  if (!isSimpleIdentifier(name)) return false;
  if (RESERVED.has(name) || GLOBALS.has(name)) return false;
  if (name.startsWith("_")) return false;
  if (binding.kind === "module") return false;

  // 1. LISTA NEGRA: Evita que a API pública do seu min.js mude de nome
  const EXPORTED_API = new Set([
    "obfuscate", 
    "obfuscateJS", 
    "obfuscateHTML", 
    "DEFAULT_OPTIONS", 
    "createAdvancedBabelPlugin"
  ]);
  if (EXPORTED_API.has(name)) return false;

  // 2. PROTEÇÃO DE EXPORTS: Impede o Babel de renomear declarações de exportação
  if (binding.path) {
    // Se o nó em si for um export (ex: export class X)
    if (typeof binding.path.isExportDeclaration === "function" && binding.path.isExportDeclaration()) {
      return false;
    }
    // Se o pai do nó for um export (ex: export const x = 1 ou export function x())
    if (binding.path.parentPath && typeof binding.path.parentPath.isExportDeclaration === "function" && binding.path.parentPath.isExportDeclaration()) {
      return false;
    }
  }

  return true;
}

function extractOptions(userOptions = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...userOptions };
  opts.intensity = clamp(parseInt(opts.intensity, 10) || 1, 1, 10);
  return opts;
}

function shouldTransformStringLiteral(path) {
  if (!path || !path.node) return false;
  if (path.parentPath && typeof path.parentPath.isDirective === "function" && path.parentPath.isDirective()) return false;
  if (path.parentPath && typeof path.parentPath.isImportDeclaration === "function" && path.parentPath.isImportDeclaration()) return false;
  if (path.parentPath && typeof path.parentPath.isExportAllDeclaration === "function" && path.parentPath.isExportAllDeclaration()) return false;
  if (path.parentPath && typeof path.parentPath.isExportNamedDeclaration === "function" && path.parentPath.isExportNamedDeclaration()) return false;
  if (path.parentPath && typeof path.parentPath.isObjectProperty === "function" && path.parentPath.isObjectProperty()) {
    if (path.parentKey === "key" && !path.parent.computed) return false;
  }
  if (path.parentPath && typeof path.parentPath.isObjectMethod === "function" && path.parentPath.isObjectMethod()) {
    if (path.parentKey === "key" && !path.parent.computed) return false;
  }
  if (path.parentPath && typeof path.parentPath.isClassMethod === "function" && path.parentPath.isClassMethod()) {
    if (path.parentKey === "key" && !path.parent.computed) return false;
  }
  if (path.parentPath && typeof path.parentPath.isClassProperty === "function" && path.parentPath.isClassProperty()) {
    if (path.parentKey === "key" && !path.parent.computed) return false;
  }
  return true;
}

function createBabelPlugin(opts, rng) {
  const stringPool = [];
  const stringMap = new Map();

  function poolString(value) {
    if (!stringMap.has(value)) {
      stringMap.set(value, stringPool.length);
      stringPool.push(value);
    }
    return stringMap.get(value);
  }

  return function babelObfuscatorPlugin({ types: t }) {
    return {
      name: "babel-complete-obfuscator",
      visitor: {
        Program: {
          enter(path) {
            if (opts.removeComments && path.hub?.file?.ast) {
              path.hub.file.ast.comments = [];
            }
            if (opts.renameVars) {
              const allBindings = path.scope.getAllBindings();
              for (const binding of Object.values(allBindings)) {
                if (!shouldRenameBinding(binding)) continue;
                const oldName = binding.identifier.name;
                const newName = path.scope.generateUidIdentifier(randomIdent(rng, 6)).name;
                try {
                  path.scope.rename(oldName, newName);
                } catch {
                  // Ignore bindings problemáticos.
                }
              }
            }
          },
          exit(path) {
            const prefixCodes = [];
            if (opts.stringArray && stringPool.length) {
              prefixCodes.push(buildStringArrayRuntimeCode(stringPool, opts, rng));
            }
            if (opts.antiHook) prefixCodes.push(buildHookGuardCode());
            if (opts.opaque) prefixCodes.push(buildOpaquePredicateCode(rng));
            if (opts.deadCode) prefixCodes.push(buildDeadCodeCode(rng));
            if (prefixCodes.length) {
              const body = parseStatements(prefixCodes.join("\n"));
              path.node.body.unshift(...body);
            }
          },
        },
        StringLiteral(path) {
          if (typeof path.node.value !== "string") return;
          if (!shouldTransformStringLiteral(path)) return;
          const value = path.node.value;
          if (opts.stringArray && value.length >= 2) {
            const idx = poolString(value);
            path.replaceWith(t.callExpression(t.identifier("__s"), [t.numericLiteral(idx)]));
            path.skip();
            return;
          }
          if (opts.splitStrings && value.length >= 8) {
            const split = splitStringLiteral(value, 2 + Math.floor(opts.intensity / 3), t);
            if (split) {
              path.replaceWith(split);
              path.skip();
              return;
            }
          }
          if (opts.base64Strings) {
            const key = `${Math.floor(rng() * 0x7fffffff).toString(36)}${Math.floor(rng() * 0x7fffffff).toString(36)}`;
            const payload = base64EncodeUnicode(value);
            const code = `(()=>{var k=${JSON.stringify(key)};var p=${JSON.stringify(payload)};return (function(t,k){var o="";for(var i=0;i<t.length;i++){o+=String.fromCharCode(t.charCodeAt(i)^k.charCodeAt(i%k.length));}var bytes=new Uint8Array(o.length);for(var j=0;j<o.length;j++)bytes[j]=o.charCodeAt(j);return new TextDecoder().decode(bytes);})(p,k)})()`;
            path.replaceWith(parseExpression(code));
            path.skip();
            return;
          }
          if (opts.hexStrings) {
            path.node.extra = { raw: stringToHexLiteral(value), rawValue: value };
          }
        },
        NumericLiteral(path) {
          if (!opts.numbers) return;
          if (!Number.isInteger(path.node.value)) return;
          if (path.node.__obf) return;
          const expr = intToExpression(path.node.value, rng, opts.intensity);
          const node = parseExpression(expr);
          node.__obf = true;
          path.replaceWith(node);
          path.skip();
        },
        BooleanLiteral(path) {
          if (!opts.booleans) return;
          if (path.node.__obf) return;
          const node = path.node.value
            ? t.unaryExpression("!", t.numericLiteral(0), true)
            : t.unaryExpression("!", t.numericLiteral(1), true);
          node.__obf = true;
          path.replaceWith(node);
          path.skip();
        },
        MemberExpression(path) {
          if (!opts.props) return;
          const { node } = path;
          if (node.computed) return;
          if (!t.isIdentifier(node.property)) return;
          if (RESERVED.has(node.property.name)) return;
          if (node.property.name === "prototype" || node.property.name === "constructor") return;
          if (node.property.name === "__proto__") return;
          node.computed = true;
          node.property = t.stringLiteral(node.property.name);
        },
        OptionalMemberExpression(path) {
          if (!opts.props) return;
          const { node } = path;
          if (node.computed) return;
          if (!t.isIdentifier(node.property)) return;
          if (RESERVED.has(node.property.name)) return;
          if (node.property.name === "prototype" || node.property.name === "constructor") return;
          if (node.property.name === "__proto__") return;
          node.computed = true;
          node.property = t.stringLiteral(node.property.name);
        },
      },
    };
  };
}

function createAdvancedBabelPlugin(opts, rng, randomIdent) {
  return function ({ types: t }) {
    function shuffle(array) {
      let currentIndex = array.length, randomIndex;
      while (currentIndex !== 0) {
        randomIndex = Math.floor(rng() * currentIndex);
        currentIndex--;
        [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
      }
      return array;
    }

    return {
      name: "babel-advanced-obfuscator",
      visitor: {
        Program: {
          enter(path) {
            if (!opts.variableProxy) return;

            const globalsToProxy = ["console", "window", "document", "process"];
            const proxiesCreated = new Map();

            path.traverse({
              Identifier(idPath) {
                if (
                  globalsToProxy.includes(idPath.node.name) &&
                  !idPath.scope.hasBinding(idPath.node.name) &&
                  idPath.isReferencedIdentifier()
                ) {
                  let proxyName = proxiesCreated.get(idPath.node.name);
                  if (!proxyName) {
                    proxyName = path.scope.generateUidIdentifier(randomIdent(rng, 6)).name;
                    proxiesCreated.set(idPath.node.name, proxyName);
                    const proxyDeclaration = t.variableDeclaration("var", [
                      t.variableDeclarator(t.identifier(proxyName), t.identifier(idPath.node.name)),
                    ]);
                    path.unshiftContainer("body", proxyDeclaration);
                  }

                  idPath.replaceWith(t.identifier(proxyName));
                  idPath.skip();
                }
              },
            });
          },
        },
        BlockStatement(path) {
          if (!opts.controlFlowFlattening) return;
          if (path.node.body.length < 2 || path.parentPath.isSwitchCase()) return;
          if (path.node.__flattened) return;

          const isFunctionBodyBlock = path.parentPath && (path.parentPath.isFunction() || path.parentPath.isArrowFunctionExpression());
          let unsafe = false;
          path.traverse({
            Function(innerPath) {
              innerPath.skip();
            },
            ReturnStatement(innerPath) {
              if (!isFunctionBodyBlock) {
                unsafe = true;
                this.stop();
              }
            },
            BreakStatement() { unsafe = true; this.stop(); },
            ContinueStatement() { unsafe = true; this.stop(); },
            ThrowStatement() { unsafe = true; this.stop(); },
          });
          if (unsafe) return;

          const originalStatements = path.node.body.slice();
          const stateLabels = originalStatements.map(() => randomIdent(rng, 8));
          const endState = randomIdent(rng, 8);
          const cases = [];
          const stateVarName = path.scope.generateUidIdentifier(randomIdent(rng, 5)).name;

          originalStatements.forEach((statement, index) => {
            const currentState = stateLabels[index];
            const nextState = index < stateLabels.length - 1 ? stateLabels[index + 1] : null;
            const statementsInCase = [statement];
            const isTerminal = t.isReturnStatement(statement) || t.isThrowStatement(statement);

            if (!isTerminal) {
              if (nextState) {
                statementsInCase.push(
                  t.expressionStatement(
                    t.assignmentExpression("=", t.identifier(stateVarName), t.stringLiteral(nextState))
                  )
                );
              } else {
                statementsInCase.push(
                  t.expressionStatement(
                    t.assignmentExpression("=", t.identifier(stateVarName), t.stringLiteral(endState))
                  )
                );
              }
              statementsInCase.push(t.breakStatement());
            }

            cases.push(t.switchCase(t.stringLiteral(currentState), statementsInCase));
          });

          shuffle(cases);
          const initStatement = t.variableDeclaration("var", [
            t.variableDeclarator(t.identifier(stateVarName), t.stringLiteral(stateLabels[0])),
          ]);
          const whileLoop = t.whileStatement(
            t.binaryExpression("!==", t.identifier(stateVarName), t.stringLiteral(endState)),
            t.blockStatement([t.switchStatement(t.identifier(stateVarName), cases)])
          );

          const newBlock = t.blockStatement([initStatement, whileLoop]);
          newBlock.__flattened = true;
          path.replaceWith(newBlock);
          path.skip();
        },
      },
    };
  };
}

function buildVmWrapper(code, opts) {
  const rng = rngFactory(seedToInt(`${opts.seed}|vm`));
  const chunkSize = Math.max(24, Math.ceil(code.length / clamp(4 + Math.floor(opts.intensity / 2), 4, 12)));
  const chunks = [];
  for (let i = 0; i < code.length; i += chunkSize) {
    chunks.push(code.slice(i, i + chunkSize));
  }

  const key = `${Math.floor(rng() * 0x7fffffff).toString(36)}${Math.floor(rng() * 0x7fffffff).toString(36)}`;
  const dataName = opts.runtimeNames ? randomIdent(rng, 7) : "__b";
  const keyName = opts.runtimeNames ? randomIdent(rng, 7) : "__k";
  const outName = opts.runtimeNames ? randomIdent(rng, 7) : "__o";
  const payload = chunks.map((c) => JSON.stringify(base64EncodeUnicode(c))).join(",");
  const decoder = `(function(t,k){var o="";for(var i=0;i<t.length;i++){o+=String.fromCharCode(t.charCodeAt(i)^k.charCodeAt(i%k.length));}var bytes=new Uint8Array(o.length);for(var j=0;j<o.length;j++)bytes[j]=o.charCodeAt(j);return new TextDecoder().decode(bytes);})`;
  const hashCode = stringHash(code).toString();
  const hashName = opts.runtimeNames ? randomIdent(rng, 7) : "__h";
  const verifierName = opts.runtimeNames ? randomIdent(rng, 7) : "__v";
  const evalName = opts.runtimeNames ? randomIdent(rng, 7) : "__e";
  return `(()=>{var ${dataName}=[${payload}];var ${keyName}=${JSON.stringify(key)};var ${outName}="";var d=${decoder};for(var i=0;i<${dataName}.length;i++){${outName}+=d(${dataName}[i],${keyName});}var ${hashName}=${hashCode};function ${verifierName}(s){var h=2166136261>>>0;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}var ${evalName}=(0,eval);if(${verifierName}(${outName})!==${hashName})throw new Error("Invalid code");${evalName}(${outName});})()`;
}

function stringHash(value) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function transformWithBabel(jsCode, opts) {
  if (!hasBabel()) {
    throw new Error("Babel Standalone não foi encontrado. Adicione @babel/standalone antes deste arquivo.");
  }
  const seed = seedToInt(opts.seed);
  const rng = rngFactory(seed);
  const plugins = [];
  if (opts.variableProxy || opts.controlFlowFlattening) {
    plugins.push(createAdvancedBabelPlugin(opts, rng, randomIdent));
  }
  plugins.push(createBabelPlugin(opts, rng));
  const result = Babel.transform(String(jsCode ?? ""), {
    ast: false,
    code: true,
    comments: !opts.removeComments,
    compact: !!opts.compact,
    minified: !!opts.compact,
    retainLines: !opts.compact,
    sourceType: "unambiguous",
    plugins,
    generatorOpts: {
      comments: !opts.removeComments,
      jsescOption: { minimal: true },
      compact: !!opts.compact,
      retainFunctionParens: true,
      quotes: "double",
    },
  });
  let code = String(result.code ?? "");
  if (opts.semicolons && !opts.compact) {
    code = code.replace(/\n{3,}/g, "\n\n");
  }
  if (opts.vmObfuscation) {
    code = buildVmWrapper(code, opts);
  }
  return code;
}

function tokenizeHTMLScripts(html, opts) {
  return String(html ?? "").replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, body) => {
    if (/\bsrc\s*=/.test(attrs)) return full;
    return `<script${attrs}>${obfuscateJS(body, opts)}<\/script>`;
  });
}

function obfuscateJS(jsCode, userOptions = {}) {
  const opts = extractOptions(userOptions);
  return transformWithBabel(String(jsCode ?? ""), opts);
}

function obfuscateHTML(htmlCode, userOptions = {}) {
  const opts = extractOptions(userOptions);
  let html = tokenizeHTMLScripts(String(htmlCode ?? ""), opts);
  if (opts.compact) {
    html = html.replace(/<!--[\s\S]*?-->/g, "");
    html = html.replace(/>\s+</g, "><");
    html = html.replace(/\n\s+/g, "\n").replace(/\s{2,}/g, " ");
    html = html.trim();
  }
  return html;
}

function obfuscate(source, type = "js", userOptions = {}) {
  return String(type).toLowerCase() === "html"
    ? obfuscateHTML(source, userOptions)
    : obfuscateJS(source, userOptions);
}

export { obfuscate, obfuscateJS, obfuscateHTML, DEFAULT_OPTIONS, createAdvancedBabelPlugin };
