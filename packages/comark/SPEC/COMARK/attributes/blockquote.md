## Input

```md
> Blockquote {attr="value"}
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
        {
          "attr": "value"
        },
        "Blockquote"
      ]
    ]
  ]
}
```

## HTML

```html
<blockquote>
  <p attr="value">Blockquote</p>
</blockquote>
```

## Markdown

```md
> Blockquote {attr="value"}
```
