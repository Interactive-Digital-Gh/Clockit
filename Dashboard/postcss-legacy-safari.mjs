// Safari before 15.4 ignores everything inside `@layer`, which is where
// Tailwind v4 puts all of its CSS — the page renders unstyled. Tailwind emits
// its layers in cascade order (properties, theme, base, components,
// utilities), so unwrapping them keeps the same result by source order.
// Also gives the small/dynamic viewport units (Safari 15.4+) a `vh` fallback.
const plugin = () => ({
  postcssPlugin: "clockit-legacy-safari",
  OnceExit(root) {
    root.walkAtRules("layer", (rule) => {
      if (rule.nodes) rule.replaceWith(rule.nodes)
      else rule.remove()
    })
    root.walkDecls((decl) => {
      if (!/\d[sdl]vh\b/.test(decl.value)) return
      const fallback = decl.value.replace(/(\d)[sdl]vh\b/g, "$1vh")
      if (decl.prev()?.prop === decl.prop && decl.prev().value === fallback) return
      decl.cloneBefore({ value: fallback })
    })
  },
})
plugin.postcss = true

export default plugin
