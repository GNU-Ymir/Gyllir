/*
 * Gyllir generated documentation — page behaviour.
 * Vanilla JS, no framework/library dependency (besides the vendored highlight.js).
 *
 * Expects, from the page markup (see res/html/*.html):
 *   - `window.GYLLIR_DOC = { title, sourceRepo }` set inline before this script loads, `title`
 *     being the qualified name of the module of the page ("index" for the root page)
 *   - `#module-list-source` — hidden <li><a href="…url…">qualified::name</a></li> list, the
 *     data source for the sidebar module tree
 *   - `#module-list` — sidebar <ul class="tree"> to populate with the module tree
 *   - `#declaration-list` — the page content, made of nested `.declaration` elements, each a
 *     `<details data-protection>` whose `<summary>` holds `.y_symbol_kind[data-kind]` and
 *     `.y_symbol_name`, and whose `.declaration-content` holds the `<pre>` of its signature, its
 *     documentation, and a `.member-list` of `details.member-group`s (see gyllir/doc/html/body.yr)
 *   - `#symbols`, `#detail`, `#module-breadcrumb` — the panes of the explorer, built from the
 *     declarations: the page is read one symbol at a time, the symbol being named by the hash
 *     of the url ('#Class', '#Class.method', '#Class.self~2' for the second overload)
 *   - `window.GYLLIR_INDEX` — the symbols of the whole site, from 'search-index.js' (written by
 *     'gyllir doc', see gyllir/doc/index.yr), searched by the Ctrl K palette
 *   - `window.GYLLIR_DOC.serve` — set by `gyllir doc serve` (see gyllir/repo/doc_server.yr) on
 *     every page it serves: the palette queries its `/symbol` index when the site has no
 *     'search-index.js' (`window.GYLLIR_DOC.symbols`, `/<target>/symbol`, when the site is one
 *     of the several targets served from the same directory)
 *   - `.theme-toggle` / `.sidebar-toggle` / `.symbols-toggle` / `.search-open` — top bar buttons
 *
 * The coverage pages load this script too: they only use the theme, the sidebar toggle and the
 * highlighting.
 */
(function () {
    "use strict";

    var config = window.GYLLIR_DOC || {};
    var THEME_KEY = "gyllir-doc-theme";
    var PRIVATE_KEY = "gyllir-doc-show-private";

    function storageGet(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function storageSet(key, value) {
        try { localStorage.setItem(key, value); } catch (e) { /* private window, blocked storage */ }
    }

    /* ---------------------------------------------------------------------
     * Theme (light/dark, system preference + manual override)
     * ------------------------------------------------------------------- */

    function initTheme() {
        var root = document.documentElement;
        var toggle = document.querySelector(".theme-toggle");
        var stored = storageGet(THEME_KEY);
        if (stored === "light" || stored === "dark") {
            root.setAttribute("data-theme", stored);
        }

        function current() {
            var attr = root.getAttribute("data-theme");
            if (attr) return attr;
            return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        }

        function refresh() {
            if (toggle) {
                toggle.textContent = current() === "dark" ? "☀" : "☾";
                toggle.setAttribute("aria-label", "Switch to " + (current() === "dark" ? "light" : "dark") + " theme");
            }
        }

        if (toggle) {
            toggle.addEventListener("click", function () {
                var next = current() === "dark" ? "light" : "dark";
                root.setAttribute("data-theme", next);
                storageSet(THEME_KEY, next);
                refresh();
            });
        }

        refresh();
    }

    /* ---------------------------------------------------------------------
     * Drawers: the modules (sidebar) and, on a phone, the symbols
     * ------------------------------------------------------------------- */

    function initDrawer(buttonSelector, paneId, attribute) {
        var toggle = document.querySelector(buttonSelector);
        var pane = document.getElementById(paneId);
        if (!toggle || !pane) return;

        var root = document.documentElement;
        toggle.addEventListener("click", function () {
            if (root.hasAttribute(attribute)) {
                root.removeAttribute(attribute);
            } else {
                root.setAttribute(attribute, "");
            }
        });

        document.addEventListener("click", function (evt) {
            if (!root.hasAttribute(attribute)) return;
            if (pane.contains(evt.target) || toggle.contains(evt.target)) return;
            root.removeAttribute(attribute);
        });
    }

    function closeDrawers() {
        document.documentElement.removeAttribute("data-sidebar-open");
        document.documentElement.removeAttribute("data-symbols-open");
    }

    /* ---------------------------------------------------------------------
     * Module tree (sidebar)
     * ------------------------------------------------------------------- */

    function readModuleList() {
        var source = document.getElementById("module-list-source");
        if (!source) return [];

        return Array.prototype.map.call(source.querySelectorAll("li > a"), function (a) {
            return { name: a.textContent.trim(), url: a.getAttribute("href") };
        });
    }

    function buildModuleTree(modules) {
        var root = { members: {} };

        modules.forEach(function (mod) {
            var parts = mod.name.split("::");
            var parent = root;

            parts.forEach(function (part, index) {
                if (index === parts.length - 1) {
                    var existing = parent.members[part];
                    parent.members[part] = {
                        type: "module", name: mod.name, url: mod.url,
                        members: existing ? existing.members : {}
                    };
                    parent = parent.members[part];
                } else {
                    var node = parent.members[part];
                    if (!node) {
                        node = { type: "package", members: {} };
                        parent.members[part] = node;
                    }
                    parent = node;
                }
            });
        });

        return root;
    }

    function isCurrentModuleBranch(qualifiedPrefix) {
        if (!config.title) return false;
        return config.title === qualifiedPrefix || config.title.indexOf(qualifiedPrefix + "::") === 0;
    }

    function populateModuleList(tree) {
        var list = document.getElementById("module-list");
        if (!list) return;

        function names(node) {
            return Object.keys(node.members).sort(function (a, b) {
                return a.localeCompare(b);
            });
        }

        function moduleLink(name, member) {
            var a = document.createElement("a");
            a.href = member.url; // already a full "*.html" href, see readModuleList()
            a.textContent = name;
            a.title = member.name;
            if (member.name === config.title) {
                a.classList.add("current");
                a.setAttribute("aria-current", "page");
            }
            return a;
        }

        function render(node, container, ancestry) {
            names(node).forEach(function (name) {
                var member = node.members[name];
                var qualified = ancestry.concat(name).join("::");
                var li = document.createElement("li");

                if (member.type === "module" && Object.keys(member.members).length === 0) {
                    li.appendChild(moduleLink(name, member));
                } else {
                    var details = document.createElement("details");
                    if (isCurrentModuleBranch(qualified)) details.open = true;

                    var summary = document.createElement("summary");
                    if (member.type === "module") {
                        summary.appendChild(moduleLink(name, member));
                    } else {
                        var span = document.createElement("span");
                        span.className = "label";
                        span.textContent = name;
                        summary.appendChild(span);
                    }
                    details.appendChild(summary);

                    var sub = document.createElement("ul");
                    details.appendChild(sub);
                    render(member, sub, ancestry.concat(name));

                    li.appendChild(details);
                }

                container.appendChild(li);
            });
        }

        list.innerHTML = "";
        render(tree, list, []);
    }

    /* ---------------------------------------------------------------------
     * Syntax highlighting
     * ------------------------------------------------------------------- */

    function registerYmirLanguage() {
        hljs.registerLanguage("ymir", function (hljs) {
            var KEYWORDS = {
                keyword: "if else while for do match return break continue throw catch import " +
                    "use in of is with as from module extern static cte pure impl over " +
                    "self super new delete assert version debug alias copy ref dmut mut " +
                    "immutable const let fn class struct trait enum union macro type " +
                    "pub prot prv priv record entity throws lazy def skips",
                type: "i8 i16 i32 i64 isize u8 u16 u32 u64 usize f32 f64 c8 c32 bool void " +
                    "string char any",
                literal: "true false null none",
            };

            return {
                name: "Ymir",
                case_insensitive: false,
                keywords: KEYWORDS,
                contains: [
                    hljs.C_LINE_COMMENT_MODE,
                    hljs.C_BLOCK_COMMENT_MODE,
                    hljs.QUOTE_STRING_MODE,
                    hljs.APOS_STRING_MODE,
                    hljs.C_NUMBER_MODE,
                    {
                        scope: "meta",
                        begin: /@[A-Za-z_]\w*/,
                    },
                    {
                        scope: "title.function",
                        begin: /\b(fn)\s+/,
                        end: /(?=[(\s])/,
                        excludeBegin: true,
                        keywords: KEYWORDS,
                    },
                    {
                        scope: "title.class",
                        begin: /\b(class|struct|trait|enum|union|record|entity)\s+/,
                        end: /(?=[({\s:])/,
                        excludeBegin: true,
                        keywords: KEYWORDS,
                    },
                ],
            };
        });
    }

    /*
     * The signatures embed real markup (see gyllir/doc/html/body.yr): `<a class="symbol-link">`
     * links, and `<span class="y_type">` for a type the site does not document, both titled with
     * the qualified name of the type. hljs.highlightElement() rewrites innerHTML from textContent,
     * which would silently drop them, so such blocks are highlighted "by hand": the elements are
     * swapped out for plain-text placeholders, the resulting text is run through hljs, and the
     * placeholders are then swapped back for the original markup inside the highlighted output.
     */
    var KEPT_MARKUP = /<a\b[^>]*>[\s\S]*?<\/a>|<span class="y_type"[^>]*>[\s\S]*?<\/span>/g;

    function highlightWithLinks(block) {
        var links = [];
        var nonce = "gyllirlink" + Math.random().toString(36).slice(2) + "x";
        var placeholderHtml = block.innerHTML.replace(KEPT_MARKUP, function (match) {
            links.push(match);
            return nonce + (links.length - 1) + nonce;
        });

        var scratch = document.createElement("div");
        scratch.innerHTML = placeholderHtml;
        var text = scratch.textContent;

        var languageMatch = block.className.match(/language-(\S+)/);
        var language = languageMatch ? languageMatch[1] : undefined;
        var result = language ? hljs.highlight(text, { language: language }) : hljs.highlightAuto(text);

        var placeholderRe = new RegExp(nonce + "(\\d+)" + nonce, "g");
        var highlighted = result.value.replace(placeholderRe, function (_, i) {
            return links[Number(i)];
        });

        block.innerHTML = highlighted;
        block.classList.add("hljs");
    }

    function initHighlighting() {
        if (typeof hljs === "undefined") return;
        registerYmirLanguage();
        hljs.configure({ languages: [] });
        document.querySelectorAll("code").forEach(function (block) {
            // plain text blocks ("```text") are left alone, and so are the languages this
            // highlight.js build does not know, rather than guessed at
            if (block.classList.contains("nohighlight")) return;
            var languageMatch = block.className.match(/language-(\S+)/);
            if (languageMatch && !hljs.getLanguage(languageMatch[1])) return;

            if (block.querySelector("a, .y_type")) {
                highlightWithLinks(block);
            } else {
                hljs.highlightElement(block);
            }
        });
    }

    /* ---------------------------------------------------------------------
     * Small helpers
     * ------------------------------------------------------------------- */

    // el("a", { class: "row", href: "#x" }, [child, "text"])
    function el(tag, attrs, children) {
        var node = document.createElement(tag);
        if (attrs) {
            Object.keys(attrs).forEach(function (key) {
                var value = attrs[key];
                if (value === null || value === undefined || value === false) return;
                if (key === "class") node.className = value;
                else if (key === "text") node.textContent = value;
                else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
                else node.setAttribute(key, value === true ? "" : value);
            });
        }
        (children || []).forEach(function (child) {
            if (child === null || child === undefined || child === "") return;
            node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
        });
        return node;
    }

    function svgIcon(path, size) {
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("width", size || 14);
        svg.setAttribute("height", size || 14);
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");
        var p = document.createElementNS(ns, "path");
        p.setAttribute("d", path);
        svg.appendChild(p);
        return svg;
    }

    var ICON_SEARCH = "M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM20 20l-3.5-3.5";
    var ICON_FILTER = "M4 6h16M7 12h10M10 18h4";
    var ICON_CHEVRON = "M9 6l6 6-6 6";

    // a deep copy of a part of the generated page, without the ids that would clash with it
    function cloneClean(node) {
        var copy = node.cloneNode(true);
        if (copy.removeAttribute) copy.removeAttribute("id");
        if (copy.querySelectorAll) {
            copy.querySelectorAll("[id]").forEach(function (e) { e.removeAttribute("id"); });
        }
        return copy;
    }

    function currentPage() {
        var page = location.pathname.split("/").pop();
        return page === "" ? "index.html" : page;
    }

    function moduleNameToPath(name) {
        return name.replace(/::/g, "/") + ".yr";
    }

    var toastTimer = null;

    function toast(message) {
        var box = document.getElementById("gyllir-toast");
        if (!box) {
            box = el("div", { id: "gyllir-toast", class: "toast", role: "status", hidden: true });
            document.body.appendChild(box);
        }
        box.textContent = message;
        box.hidden = false;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { box.hidden = true; }, 2600);
    }

    /* ---------------------------------------------------------------------
     * Kinds: the 'data-kind' of a declaration, its glyph and its family
     * ------------------------------------------------------------------- */

    var KINDS = {
        "class": ["cls", "type"], "record": ["rec", "type"], "entity": ["ent", "type"],
        "enum": ["enum", "type"], "trait": ["trt", "trait"], "union": ["uni", "type"],
        "type": ["type", "type"], "member": ["mem", "type"], "tag": ["tag", "other"],
        "fn": ["fn", "call"], "ctor": ["new", "call"], "self": ["new", "call"], "macro": ["mac", "call"],
        "let": ["let", "val"], "def": ["def", "val"],
        "assert": ["asr", "other"], "module": ["mod", "other"]
    };

    function kindInfo(kind) {
        var k = KINDS[kind] || [kind || "?", "other"];
        return { glyph: k[0], family: k[1] };
    }

    function glyph(kind) {
        var info = kindInfo(kind);
        return el("span", { class: "glyph g-" + info.family, title: kind, text: info.glyph });
    }

    // the filters of the symbols pane, and the sections it lists the declarations of the module in
    var CHIPS = [["all", "All"], ["type", "Types"], ["call", "Callables"], ["val", "Values"]];
    var SECTIONS = [["Types", ["type", "trait"]], ["Functions", ["call"]], ["Values", ["val"]], ["Other", ["other"]]];

    function inChip(node, chip) {
        if (chip === "all") return true;
        if (chip === "type") return node.family === "type" || node.family === "trait";
        return node.family === chip;
    }

    /* ---------------------------------------------------------------------
     * The model of the page, read from the declarations the generator wrote
     * ------------------------------------------------------------------- */

    function directDeclarations(container) {
        return Array.prototype.filter.call(container.querySelectorAll(".declaration"), function (decl) {
            var p = decl.parentElement;
            while (p && p !== container) {
                if (p.classList.contains("declaration")) return false;
                p = p.parentElement;
            }
            return true;
        });
    }

    function childOf(parent, selector) {
        if (!parent) return null;
        for (var i = 0; i < parent.children.length; i += 1) {
            if (parent.children[i].matches(selector)) return parent.children[i];
        }
        return null;
    }

    function summaryLabel(details) {
        var summary = childOf(details, "summary");
        return summary ? summary.textContent.replace(/\s+/g, " ").trim() : "";
    }

    function shorten(text) {
        text = text.replace(/\s+/g, " ").trim();
        var match = text.match(/^(.+?[.!?])(\s|$)/);
        if (match) text = match[1];
        return text.length > 160 ? text.slice(0, 157) + "…" : text;
    }

    // the first sentence of a documentation (of what it returns when it has no description), ""
    // when there is none
    function firstSentence(parts) {
        var i, first;
        for (i = 0; i < parts.length; i += 1) {
            var desc = parts[i].matches(".doc-desc") ? parts[i] : parts[i].querySelector(".doc-desc");
            if (!desc) continue;
            first = desc.querySelector("p") || desc;
            if (first.textContent.trim()) return shorten(first.textContent);
        }
        for (i = 0; i < parts.length; i += 1) {
            var returns = parts[i].querySelector(".doc-returns .doc-section-body");
            if (!returns) continue;
            first = returns.querySelector("p") || returns;
            if (first.textContent.trim()) return "Returns " + shorten(first.textContent);
        }
        return "";
    }

    // "Error: when ..." in an '@throws' section: the name of the exception is set apart
    function markThrows(root) {
        root.querySelectorAll(".doc-throws li").forEach(function (li) {
            var text = li.firstChild;
            if (!text || text.nodeType !== 3) return;
            var match = /^(\s*)([A-Za-z_][\w:!{}.]*)\s*:\s*/.exec(text.nodeValue);
            if (!match) return;
            text.nodeValue = text.nodeValue.slice(match[0].length);
            li.insertBefore(el("span", { class: "doc-throw-name", text: match[2] }), text);
            li.insertBefore(document.createTextNode(" — "), text);
        });
    }

    // the names of the parameters of a signature, "(a, b)", what tells overloads apart
    function paramHint(code) {
        if (!code) return "";
        var text = code.textContent;
        var open = text.indexOf("(");
        if (open < 0) return "";

        var parts = [], current = "", depth = 0, closed = false;
        for (var i = open + 1; i < text.length; i += 1) {
            var c = text[i];
            if (c === ")" && depth === 0) { parts.push(current); closed = true; break; }
            if (c === "(" || c === "[" || c === "{") depth += 1;
            if (c === ")" || c === "]" || c === "}") depth -= 1;
            if (c === "," && depth === 0) { parts.push(current); current = ""; continue; }
            current += c;
        }
        if (!closed) return "";

        var names = parts.map(function (p) {
            var colon = p.indexOf(":");
            var words = (colon >= 0 ? p.slice(0, colon) : p).trim().split(/\s+/);
            return words[words.length - 1];
        }).filter(function (n) { return n && n !== "self"; });

        return "(" + names.join(", ") + ")";
    }

    function Model(container) {
        this.byId = {};
        this.byQName = {};
        this.all = [];
        this.top = [];
        this.module = config.title && config.title !== "index" ? config.title : "";

        var self = this;
        this.top = directDeclarations(container).map(function (decl) { return self.parse(decl, null, ""); });
        this.label(this.top);
        this.sortTop();

        var description = childOf(container, ".module-description");
        this.description = description ? description.querySelector(".member-group-body") : null;

        this.submodules = [];
        container.querySelectorAll(".module-table tbody tr").forEach(function (tr) {
            var link = tr.querySelector("td a");
            if (!link) return;
            var cells = tr.querySelectorAll("td");
            self.submodules.push({
                name: link.textContent.trim(),
                url: link.getAttribute("href"),
                prv: !!tr.querySelector(".y_protection"),
                summary: cells.length > 1 ? cells[1].textContent.replace(/\s+/g, " ").trim() : ""
            });
        });

        this.graphs = [];
        Array.prototype.forEach.call(container.children, function (child) {
            if (child.matches("details.member-group") && child.querySelector(".hierarchy")) {
                self.graphs.push({ label: summaryLabel(child), el: child.querySelector(".hierarchy") });
            }
        });
    }

    Model.prototype.parse = function (decl, parent, groupLabel) {
        var summary = childOf(decl, "summary");
        var content = childOf(decl, ".declaration-content");
        var kindEl = summary ? summary.querySelector(".y_symbol_kind") : null;
        var nameEl = summary ? summary.querySelector(".y_symbol_name") : null;
        var kind = kindEl ? kindEl.getAttribute("data-kind") || "" : "";

        var node = {
            kind: kind,
            family: kindInfo(kind).family,
            name: nameEl ? nameEl.textContent.trim() : "",
            prot: decl.getAttribute("data-protection") || "pub",
            parent: parent,
            group: groupLabel,
            templates: summary ? summary.querySelector(".y_template_params") : null,
            code: null,
            docs: [],
            groups: [],
            graphs: [],
            members: []
        };

        var base = node.name || kind;
        node.qname = parent ? parent.qname + "." + base : base;
        var id = node.qname, n = 2;
        while (this.byId[id]) { id = node.qname + "~" + n; n += 1; }
        node.id = id;
        this.byId[id] = node;
        if (node.name && !this.byQName[node.qname]) this.byQName[node.qname] = node;
        this.all.push(node);

        var self = this;
        if (content) {
            Array.prototype.forEach.call(content.children, function (child) {
                if (!node.code && child.tagName === "PRE") {
                    node.code = child;
                } else if (child.matches(".member-list")) {
                    self.parseMembers(node, child);
                } else {
                    node.docs.push(child);
                }
            });
        }

        node.summary = firstSentence(node.docs);
        node.groups.forEach(function (g) { node.members = node.members.concat(g.members); });
        this.label(node.members);
        return node;
    };

    Model.prototype.parseMembers = function (node, list) {
        var self = this;
        var values = [];
        Array.prototype.forEach.call(list.children, function (child) {
            if (child.matches("details.member-group")) {
                var label = summaryLabel(child);
                if (child.querySelector(".hierarchy")) {
                    node.graphs.push({ label: label, el: child.querySelector(".hierarchy") });
                    return;
                }
                var inner = childOf(child, ".member-list");
                node.groups.push({
                    label: label,
                    members: inner ? directDeclarations(inner).map(function (d) { return self.parse(d, node, label); }) : []
                });
            } else if (child.matches(".declaration")) {
                // the values of an enum are not grouped by the generator
                values.push(self.parse(child, node, "Values"));
            }
        });
        if (values.length) node.groups.push({ label: "Values", members: values });
    };

    // the name a declaration is listed under: its parameters are added when it is overloaded
    Model.prototype.label = function (nodes) {
        var counts = {};
        nodes.forEach(function (n) { counts[n.name] = (counts[n.name] || 0) + 1; });
        nodes.forEach(function (n) {
            n.hint = counts[n.name] > 1 ? paramHint(n.code) : "";
            n.label = n.name || n.kind;
        });
    };

    // the declarations of the module, section by section (types, then functions, ...)
    Model.prototype.sortTop = function () {
        var ordered = [];
        var top = this.top;
        SECTIONS.forEach(function (s) {
            top.forEach(function (n) { if (s[1].indexOf(n.family) >= 0) ordered.push(n); });
        });
        this.top = ordered;
    };

    Model.prototype.find = function (id) {
        return Object.prototype.hasOwnProperty.call(this.byId, id) ? this.byId[id] : null;
    };

    /* ---------------------------------------------------------------------
     * The explorer
     * ------------------------------------------------------------------- */

    function Explorer(model) {
        this.model = model;
        this.project = (document.querySelector(".brand span") || {}).textContent || "";
        this.modules = {};
        var self = this;
        readModuleList().forEach(function (m) { self.modules[m.name] = m.url; });

        this.chip = "all";
        this.filter = "";
        this.collapsed = {};
        this.hasPrivate = model.all.some(function (n) { return n.prot === "prv"; });
        this.showPrivate = storageGet(PRIVATE_KEY) !== "false";
        this.current = null;

        this.detail = document.getElementById("detail");
        this.symbols = document.getElementById("symbols");
        this.breadcrumb = document.getElementById("module-breadcrumb");

        this.buildSymbolsPane();
        this.palette = new Palette(this);

        var searchButton = document.querySelector(".search-open");
        if (searchButton) {
            searchButton.hidden = false;
            searchButton.addEventListener("click", function () { self.palette.open(""); });
        }
        // a page declaring nothing (a module holding sub modules only, the index of the site) has
        // no symbols pane, the detail taking its width. A page whose declarations are all private
        // keeps it, even when they are hidden, since the switch showing them is in it
        var hasSymbols = model.top.length > 0;
        var symbolsToggle = document.querySelector(".symbols-toggle");
        if (symbolsToggle) symbolsToggle.hidden = !hasSymbols;
        document.documentElement.classList.toggle("no-symbols", !hasSymbols);

        window.addEventListener("hashchange", function () { self.route(); });
        document.addEventListener("keydown", function (evt) { self.onKey(evt); });

        this.symbols.hidden = !hasSymbols;
        this.detail.hidden = false;
        document.documentElement.classList.add("explorer-ready");
    }

    Explorer.prototype.isShown = function (node) {
        return this.showPrivate || node.prot !== "prv";
    };

    Explorer.prototype.onKey = function (evt) {
        var target = evt.target;
        var typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

        if ((evt.key === "k" || evt.key === "K") && (evt.ctrlKey || evt.metaKey)) {
            evt.preventDefault();
            this.palette.open("");
        } else if (evt.key === "/" && !typing) {
            evt.preventDefault();
            this.palette.open("");
        } else if (evt.key === "Escape") {
            if (this.palette.isOpen()) this.palette.close();
            else closeDrawers();
        }
    };

    /* ----- routing ----- */

    Explorer.prototype.route = function () {
        var hash = decodeURIComponent(location.hash.slice(1));
        var node = hash ? this.model.find(hash) : null;
        this.current = node;

        if (node) this.renderNode(node); else this.renderModule();
        this.renderBreadcrumb();
        this.markCurrent();
        closeDrawers();

        var title = node ? node.qname + " · " : "";
        document.title = title + (this.model.module || this.project) + (this.project && this.model.module ? " · " + this.project : "");
        window.scrollTo(0, 0);
    };

    // a '?symbol=<name qualified in the page>' link, from the search of another page
    Explorer.prototype.resolveRequestedSymbol = function () {
        var match = /[?&]symbol=([^&]*)/.exec(location.search);
        if (!match) return;

        var name = decodeURIComponent(match[1].replace(/\+/g, " "));
        var node = this.model.byQName[name];
        try {
            history.replaceState(null, "", location.pathname + (node ? "#" + node.id : location.hash));
        } catch (e) {
            // history unavailable (e.g. file://): the hash still selects the symbol
            if (node) location.hash = node.id;
        }
    };

    /* ----- breadcrumb ----- */

    Explorer.prototype.renderBreadcrumb = function () {
        var nav = this.breadcrumb;
        if (!nav) return;
        nav.innerHTML = "";

        var crumbs = [];
        var module = this.model.module;
        var self = this;
        if (module) {
            var parts = module.split("::");
            parts.forEach(function (part, i) {
                var qualified = parts.slice(0, i + 1).join("::");
                var last = i === parts.length - 1;
                var href = last ? "#" : self.modules[qualified] || null;
                crumbs.push({ text: part, href: href, current: last && !self.current });
            });
        } else {
            crumbs.push({ text: this.project || "index", href: "#", current: !this.current });
        }

        if (this.current) {
            var chain = [];
            for (var n = this.current; n; n = n.parent) chain.unshift(n);
            chain.forEach(function (n, i) {
                var last = i === chain.length - 1;
                crumbs.push({ text: n.label + (n.hint ? " " + n.hint : ""), href: last ? null : "#" + n.id, current: last });
            });
        }

        crumbs.forEach(function (c, i) {
            if (i !== 0) nav.appendChild(el("span", { class: "crumb-sep", "aria-hidden": "true", text: "::" }));
            if (c.current || !c.href) {
                nav.appendChild(el("span", { class: c.current ? "crumb-current" : "", "aria-current": c.current ? "page" : null, text: c.text }));
            } else {
                nav.appendChild(el("a", { href: c.href, text: c.text }));
            }
        });
    };

    /* ----- the symbols pane ----- */

    Explorer.prototype.buildSymbolsPane = function () {
        var self = this;
        var pane = this.symbols;
        pane.innerHTML = "";

        var input = el("input", {
            type: "text", placeholder: "Filter " + (this.model.module.split("::").pop() || this.project),
            "aria-label": "Filter the symbols of this module", autocomplete: "off", spellcheck: "false"
        });
        input.addEventListener("input", function () {
            self.filter = input.value.trim().toLowerCase();
            self.renderSymbols();
        });

        this.chipButtons = CHIPS.map(function (c) {
            var count = el("span", { class: "chip-count" });
            var button = el("button", { type: "button", class: "chip", "aria-pressed": c[0] === self.chip ? "true" : "false" },
                            [c[1] + " ", count]);
            button.addEventListener("click", function () {
                self.chip = c[0];
                self.renderSymbols();
            });
            return { key: c[0], button: button, count: count };
        });

        var head = el("div", { class: "symbols-head" }, [
            el("label", { class: "symbols-filter" }, [svgIcon(ICON_FILTER), input]),
            el("div", { class: "chips", role: "group", "aria-label": "Kinds of symbols" },
               this.chipButtons.map(function (c) { return c.button; }))
        ]);

        if (this.hasPrivate) {
            var checkbox = el("input", { type: "checkbox" });
            checkbox.checked = this.showPrivate;
            checkbox.addEventListener("change", function () {
                self.showPrivate = checkbox.checked;
                storageSet(PRIVATE_KEY, self.showPrivate ? "true" : "false");
                self.renderSymbols();
                self.route();
            });
            var nbPrivate = this.model.all.filter(function (n) { return n.prot === "prv"; }).length;
            head.appendChild(el("label", { class: "switch" }, [
                checkbox, el("span", { class: "switch-track", "aria-hidden": "true" }),
                "Show private symbols",
                el("span", { class: "switch-count", text: nbPrivate + " private" })
            ]));
        }

        this.list = el("div", { class: "symbols-list" });
        this.count = el("span");
        var foot = el("div", { class: "symbols-foot" }, [
            this.count,
            el("span", {}, ["Generated with ", el("a", { href: "https://github.com/GNU-Ymir/Gyllir", text: "Gyllir" })])
        ]);

        pane.appendChild(head);
        pane.appendChild(this.list);
        pane.appendChild(foot);
        this.renderSymbols();
    };

    Explorer.prototype.matches = function (node) {
        if (!this.isShown(node) || !inChip(node, this.chip)) return false;
        if (!this.filter) return true;
        return node.label.toLowerCase().indexOf(this.filter) >= 0;
    };

    Explorer.prototype.renderSymbols = function () {
        var self = this;
        var list = this.list;
        list.innerHTML = "";

        this.chipButtons.forEach(function (c) {
            c.button.setAttribute("aria-pressed", c.key === self.chip ? "true" : "false");
            c.count.textContent = self.model.all.filter(function (n) { return self.isShown(n) && inChip(n, c.key); }).length;
        });

        var shown = 0;
        var sections = [];
        SECTIONS.forEach(function (s) {
            var rows = [];
            self.model.top.forEach(function (node) {
                if (s[1].indexOf(node.family) < 0) return;

                var members = node.members.filter(function (m) { return self.matches(m); });
                var visible = self.matches(node);
                if (!visible && members.length === 0) return;
                shown += (visible ? 1 : 0) + members.length;
                rows.push(self.symbolGroup(node, members));
            });
            if (rows.length) sections.push({ label: s[0], rows: rows });
        });

        sections.forEach(function (s) {
            if (sections.length > 1) list.appendChild(el("div", { class: "pane-label symbols-section", text: s.label }));
            s.rows.forEach(function (r) { list.appendChild(r); });
        });

        if (shown === 0) {
            var search = el("button", { type: "button", class: "link-button", text: "search the whole site" });
            search.addEventListener("click", function () { self.palette.open(self.filter); });
            list.appendChild(el("p", { class: "symbols-empty" }, [
                this.filter ? "Nothing here matches “" + this.filter + "”. Try to " : "Nothing to show. Try to ", search, "."
            ]));
        }

        var total = this.model.all.filter(function (n) { return self.isShown(n); }).length;
        this.count.textContent = shown + " of " + total + " symbols";
        this.markCurrent();
    };

    Explorer.prototype.symbolLink = function (node, top) {
        var cls = "sym" + (top ? " top" : "") + (node.prot === "prv" ? " prv" : "");
        // the symbol may already be the one shown: no hash change, the drawer is closed here
        return el("a", { class: cls, href: "#" + node.id, "data-id": node.id, title: node.qname, onclick: closeDrawers }, [
            glyph(node.kind),
            el("span", { class: "sym-name" }, [node.label, node.hint ? el("span", { class: "sym-hint", text: " " + node.hint }) : null]),
            node.prot === "prv" ? el("span", { class: "sym-side", text: "prv" }) : null
        ]);
    };

    Explorer.prototype.symbolGroup = function (node, members) {
        var self = this;
        var group = el("div", { class: "sym-group" });
        var head = el("div", { class: "sym-group-head" });

        if (node.members.length === 0) {
            head.appendChild(el("span", { class: "sym-spacer" }));
            head.appendChild(this.symbolLink(node, true));
            group.appendChild(head);
            return group;
        }

        // a filter opens every group it finds members in
        var open = this.filter ? members.length > 0 : !this.collapsed[node.id];
        var toggle = el("button", {
            type: "button", class: "sym-toggle", "aria-expanded": open ? "true" : "false",
            "aria-label": (open ? "Collapse " : "Expand ") + node.label
        }, [svgIcon(ICON_CHEVRON, 12)]);

        var link = this.symbolLink(node, true);
        if (node.prot !== "prv") {
            link.appendChild(el("span", { class: "sym-side", text: String(members.length) }));
        }

        var list = el("div", { class: "sym-members", hidden: !open });
        members.forEach(function (m) { list.appendChild(self.symbolLink(m, false)); });

        toggle.addEventListener("click", function () {
            var nowOpen = list.hidden;
            list.hidden = !nowOpen;
            toggle.setAttribute("aria-expanded", nowOpen ? "true" : "false");
            toggle.setAttribute("aria-label", (nowOpen ? "Collapse " : "Expand ") + node.label);
            self.collapsed[node.id] = !nowOpen;
        });

        head.appendChild(toggle);
        head.appendChild(link);
        group.appendChild(head);
        group.appendChild(list);
        return group;
    };

    Explorer.prototype.markCurrent = function () {
        var id = this.current ? this.current.id : null;
        var found = null;
        this.list.querySelectorAll(".sym").forEach(function (a) {
            var on = a.getAttribute("data-id") === id;
            a.classList.toggle("current", on);
            if (on) {
                a.setAttribute("aria-current", "true");
                found = a;
            } else {
                a.removeAttribute("aria-current");
            }
        });

        if (found) {
            var members = found.closest(".sym-members");
            if (members && members.hidden) {
                members.hidden = false;
                var toggle = members.previousElementSibling.querySelector(".sym-toggle");
                if (toggle) toggle.setAttribute("aria-expanded", "true");
            }
            if (found.scrollIntoView) found.scrollIntoView({ block: "nearest" });
        }
    };

    /* ----- the detail pane ----- */

    Explorer.prototype.sourceLink = function () {
        if (!config.sourceRepo || !this.model.module) return null;
        return el("a", { href: config.sourceRepo + moduleNameToPath(this.model.module), text: "Source" });
    };

    Explorer.prototype.copyLinkButton = function () {
        var button = el("button", { type: "button", class: "link-button", text: "Copy link" });
        button.addEventListener("click", function () {
            var url = location.href;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(function () {
                    toast("Link copied");
                }, function () {
                    toast(url);
                });
            } else {
                toast(url);
            }
        });
        return button;
    };

    Explorer.prototype.row = function (node) {
        return el("a", { class: "row" + (node.prot === "prv" ? " prv" : ""), href: "#" + node.id }, [
            glyph(node.kind),
            el("span", { class: "row-name" }, [node.label, node.hint ? el("span", { class: "sym-hint", text: " " + node.hint }) : null]),
            el("span", { class: "row-sum" + (node.summary ? "" : " none"), text: node.summary || "Undocumented" }),
            node.prot === "prv" ? el("span", { class: "tag", text: "prv" }) : null
        ]);
    };

    Explorer.prototype.rows = function (label, nodes) {
        var self = this;
        var shown = nodes.filter(function (n) { return self.isShown(n); });
        if (shown.length === 0) return [];
        return [
            el("h2", { class: "detail-h2", text: label }),
            el("div", { class: "rows" }, shown.map(function (n) { return self.row(n); }))
        ];
    };

    Explorer.prototype.graph = function (g, open) {
        var details = el("details", { class: "detail-graph", open: !!open }, [
            el("summary", { text: g.label || "Hierarchy" }),
            cloneClean(g.el)
        ]);
        return details;
    };

    Explorer.prototype.foot = function () {
        return el("p", { class: "detail-foot" }, [
            "Generated with ", el("a", { href: "https://github.com/GNU-Ymir/Gyllir", text: "Gyllir" })
        ]);
    };

    Explorer.prototype.renderModule = function () {
        var self = this;
        var model = this.model;
        var detail = this.detail;
        detail.innerHTML = "";

        var name = model.module ? model.module.split("::").pop() : this.project || "index";
        detail.appendChild(el("div", { class: "detail-head" }, [
            glyph("module"),
            el("h1", { class: "detail-name", text: name }),
            el("span", { class: "detail-actions" }, [this.sourceLink()])
        ]));
        detail.appendChild(el("div", { class: "detail-loc" }, model.module
            ? ["Module ", el("code", { text: model.module })]
            : ["The documentation of ", el("code", { text: this.project || "the package" })]));

        if (model.description && model.description.children.length) {
            Array.prototype.forEach.call(model.description.children, function (c) { detail.appendChild(cloneClean(c)); });
        } else {
            detail.appendChild(el("p", { class: "detail-undocumented", text: "No module documentation." }));
        }

        if (model.submodules.length) {
            detail.appendChild(el("h2", { class: "detail-h2", text: "Modules" }));
            detail.appendChild(el("div", { class: "rows" }, model.submodules.filter(function (m) {
                return self.showPrivate || !m.prv;
            }).map(function (m) {
                return el("a", { class: "row" + (m.prv ? " prv" : ""), href: m.url }, [
                    glyph("module"),
                    el("span", { class: "row-name", text: m.name }),
                    el("span", { class: "row-sum" + (m.summary ? "" : " none"), text: m.summary || "Undocumented" }),
                    m.prv ? el("span", { class: "tag", text: "prv" }) : null
                ]);
            })));
        }

        SECTIONS.forEach(function (s) {
            var nodes = model.top.filter(function (n) { return s[1].indexOf(n.family) >= 0; });
            self.rows(s[0], nodes).forEach(function (e) { detail.appendChild(e); });
        });

        model.graphs.forEach(function (g) { detail.appendChild(self.graph(g, false)); });
        detail.appendChild(this.foot());
    };

    Explorer.prototype.siblings = function (node) {
        var self = this;
        var list = node.parent ? node.parent.members : this.model.top;
        return list.filter(function (n) { return self.isShown(n) || n === node; });
    };

    Explorer.prototype.renderNode = function (node) {
        var self = this;
        var detail = this.detail;
        detail.innerHTML = "";

        var protTag = node.prot === "prv" ? "private" : node.prot === "prot" ? "protected" : null;
        detail.appendChild(el("div", { class: "detail-head" }, [
            glyph(node.kind),
            el("h1", { class: "detail-name" }, [node.label, node.templates ? cloneClean(node.templates) : null]),
            protTag ? el("span", { class: "tag", text: protTag }) : null,
            el("span", { class: "detail-actions" }, [this.copyLinkButton(), this.sourceLink()])
        ]));

        if (node.parent) {
            var role = (node.group || "Members").replace(/s$/, "");
            detail.appendChild(el("div", { class: "detail-loc" }, [
                role + " of ", el("a", { href: "#" + node.parent.id, text: node.parent.label })
            ]));
        } else {
            detail.appendChild(el("div", { class: "detail-loc" }, [
                "Declared in ", el("a", { href: "#", text: this.model.module || this.project })
            ]));
        }

        if (node.code) {
            var code = cloneClean(node.code);
            code.classList.add("signature");
            detail.appendChild(code);
        }

        if (node.docs.length) {
            node.docs.forEach(function (d) {
                var copy = cloneClean(d);
                markThrows(copy);
                detail.appendChild(copy);
            });
        } else {
            detail.appendChild(el("p", { class: "detail-undocumented", text: "Undocumented." }));
        }

        node.graphs.forEach(function (g) { detail.appendChild(self.graph(g, false)); });
        node.groups.forEach(function (g) {
            self.rows(g.label, g.members).forEach(function (e) { detail.appendChild(e); });
        });

        var siblings = this.siblings(node);
        var index = siblings.indexOf(node);
        var prev = index > 0 ? siblings[index - 1] : null;
        var next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;
        if (prev || next) {
            detail.appendChild(el("nav", { class: "detail-pager", "aria-label": "Previous and next symbols" }, [
                prev ? el("a", { class: "prev", href: "#" + prev.id, text: "← " + prev.label }) : null,
                next ? el("a", { class: "next", href: "#" + next.id, text: next.label + " →" }) : null
            ]));
        }

        detail.appendChild(this.foot());
    };

    /* ---------------------------------------------------------------------
     * Symbol search (Ctrl K): every symbol of the site
     *
     * The index comes from 'search-index.js' (a static 'gyllir doc' output, file:// urls
     * included); without it, a page served by 'gyllir doc serve' queries POST /symbol, and any
     * other page only searches its own symbols.
     * ------------------------------------------------------------------- */

    // the site of one target among several served from the same directory queries its own
    // route, which the server names in the configuration object (see gyllir/repo/doc_server.yr)
    var SYMBOL_ENDPOINT = typeof config.symbols === "string" ? config.symbols : "/symbol";
    var QUERY_DEBOUNCE_MS = 120;
    var MAX_RESULTS = 50;

    function Palette(explorer) {
        this.explorer = explorer;
        this.selected = 0;
        this.results = [];
        this.pending = 0;
        this.timer = null;

        var self = this;
        this.input = el("input", {
            type: "text", autocomplete: "off", spellcheck: "false",
            placeholder: "Search every symbol of " + (explorer.project || "the site"),
            "aria-label": "Search every symbol", "aria-controls": "palette-results"
        });
        this.list = el("ul", { class: "palette-results", id: "palette-results", role: "listbox" });
        var close = el("button", { type: "button", class: "palette-close", text: "Esc", "aria-label": "Close" });
        close.addEventListener("click", function () { self.close(); });

        this.box = el("div", { class: "palette-box" }, [
            el("label", { class: "palette-input" }, [svgIcon(ICON_SEARCH, 18), this.input, close]),
            this.list,
            el("div", { class: "palette-foot" }, [
                el("span", { text: "↑ ↓ move" }), el("span", { text: "Enter open" }), el("span", { text: "Esc close" })
            ])
        ]);
        this.root = el("div", { class: "palette", role: "dialog", "aria-modal": "true", "aria-label": "Search every symbol", hidden: true }, [this.box]);
        this.root.addEventListener("mousedown", function (evt) {
            if (!self.box.contains(evt.target)) self.close();
        });
        document.body.appendChild(this.root);

        this.input.addEventListener("input", function () { self.query(); });
        this.input.addEventListener("keydown", function (evt) { self.onKey(evt); });

        this.index = Array.isArray(window.GYLLIR_INDEX) ? window.GYLLIR_INDEX : null;
    }

    Palette.prototype.isOpen = function () {
        return !this.root.hidden;
    };

    Palette.prototype.open = function (text) {
        this.previousFocus = document.activeElement;
        this.root.hidden = false;
        if (text !== undefined && text !== "") this.input.value = text;
        this.input.focus();
        this.input.select();
        this.query();
    };

    Palette.prototype.close = function () {
        this.root.hidden = true;
        if (this.previousFocus && this.previousFocus.focus) this.previousFocus.focus();
    };

    Palette.prototype.localEntries = function () {
        var module = this.explorer.model.module;
        var page = currentPage();
        return this.explorer.model.all.filter(function (n) { return n.name; }).map(function (n) {
            return { name: n.qname, kind: n.kind, module: module, url: page };
        });
    };

    Palette.prototype.search = function (entries, query) {
        var q = query.toLowerCase();
        var exact = [], prefixed = [], inner = [];
        entries.forEach(function (e) {
            var name = e.name.toLowerCase();
            var last = name.split(/::|\./).pop();
            if (name === q || last === q) exact.push(e);
            else if (last.indexOf(q) === 0 || name.indexOf(q) === 0) prefixed.push(e);
            else if (name.indexOf(q) >= 0) inner.push(e);
        });
        return exact.concat(prefixed, inner).slice(0, MAX_RESULTS);
    };

    Palette.prototype.query = function () {
        var self = this;
        var query = this.input.value.trim();
        if (this.timer) clearTimeout(this.timer);
        this.pending += 1;

        if (query === "") {
            this.render([], "");
            return;
        }

        if (this.index) {
            this.render(this.search(this.index, query), query);
        } else if (config.serve === true) {
            var id = this.pending;
            this.timer = setTimeout(function () {
                fetch(SYMBOL_ENDPOINT, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ query: query, type: "" })
                }).then(function (res) {
                    if (!res.ok) throw new Error("failed to query " + SYMBOL_ENDPOINT);
                    return res.json();
                }).then(function (data) {
                    // only the answer to the most recent keystroke is rendered
                    if (id === self.pending) self.render(data.results || [], query);
                }).catch(function () {
                    if (id === self.pending) self.render(self.search(self.localEntries(), query), query);
                });
            }, QUERY_DEBOUNCE_MS);
        } else {
            this.render(this.search(this.localEntries(), query), query);
        }
    };

    Palette.prototype.href = function (result) {
        if (result.kind === "module") return result.url;
        if (result.url === currentPage()) {
            var node = this.explorer.model.byQName[result.name];
            if (node) return "#" + node.id;
        }
        return result.url + "?symbol=" + encodeURIComponent(result.name);
    };

    function highlightMatch(name, query) {
        var at = query ? name.toLowerCase().indexOf(query.toLowerCase()) : -1;
        if (at < 0) return [name];
        return [name.slice(0, at), el("mark", { text: name.slice(at, at + query.length) }), name.slice(at + query.length)];
    }

    Palette.prototype.render = function (results, query) {
        var self = this;
        this.results = results;
        this.selected = 0;
        this.list.innerHTML = "";

        if (query && results.length === 0) {
            this.list.appendChild(el("li", { class: "palette-empty", text: "No symbol matches “" + query + "”." }));
            return;
        }

        results.forEach(function (r, i) {
            var link = el("a", { href: self.href(r), role: "option", id: "palette-option-" + i }, [
                glyph(r.kind),
                el("span", { class: "palette-name" }, highlightMatch(r.name, query)),
                el("span", { class: "palette-module", text: r.kind === "module" ? "" : r.module || "" })
            ]);
            link.addEventListener("click", function () { self.close(); });
            link.addEventListener("mousemove", function () { self.highlight(i); });
            self.list.appendChild(el("li", {}, [link]));
        });
        this.highlight(0);
    };

    Palette.prototype.highlight = function (index) {
        var links = this.list.querySelectorAll("a");
        if (links.length === 0) return;
        this.selected = ((index % links.length) + links.length) % links.length;
        var self = this;
        links.forEach(function (a, i) {
            if (i === self.selected) {
                a.setAttribute("aria-selected", "true");
                self.input.setAttribute("aria-activedescendant", a.id);
                if (a.scrollIntoView) a.scrollIntoView({ block: "nearest" });
            } else {
                a.removeAttribute("aria-selected");
            }
        });
    };

    Palette.prototype.onKey = function (evt) {
        if (evt.key === "ArrowDown" || evt.key === "ArrowUp") {
            evt.preventDefault();
            this.highlight(this.selected + (evt.key === "ArrowDown" ? 1 : -1));
        } else if (evt.key === "Enter") {
            evt.preventDefault();
            var links = this.list.querySelectorAll("a");
            var target = links[this.selected];
            if (target) {
                this.close();
                location.href = target.getAttribute("href");
            }
        } else if (evt.key === "Escape") {
            evt.preventDefault();
            evt.stopPropagation();
            this.close();
        }
    };

    /* ---------------------------------------------------------------------
     * Boot
     * ------------------------------------------------------------------- */

    function initExplorer() {
        var container = document.getElementById("declaration-list");
        if (!container || !document.getElementById("detail") || !document.getElementById("symbols")) return;

        var explorer = new Explorer(new Model(container));
        explorer.resolveRequestedSymbol();
        explorer.route();
    }

    document.addEventListener("DOMContentLoaded", function () {
        initTheme();
        initDrawer(".sidebar-toggle", "sidebar", "data-sidebar-open");
        initDrawer(".symbols-toggle", "symbols", "data-symbols-open");
        initHighlighting();

        populateModuleList(buildModuleTree(readModuleList()));
        initExplorer();
    });
})();
