## Input

```md
> Quote :badge[x] end
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "blockquote",
      {},
      [
        "p",
        {},
        "Quote ",
        [
          "badge",
          {},
          "x"
        ],
        " end"
      ]
    ]
  ]
}
```

## HTML

```html
<blockquote>
  <p>
    Quote <badge>x</badge> end
  </p>
</blockquote>
```

## Markdown

```md
> Quote :badge[x] end
```

## Markdown HTML

```md
> Quote <badge>x</badge> end
```
