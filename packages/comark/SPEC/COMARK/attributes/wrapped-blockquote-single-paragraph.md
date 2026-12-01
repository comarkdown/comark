## Input

```md
::blockquote{attr="value"}
> Blockquote paragraph 1
::
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "blockquote",
      {
        "attr": "value"
      },
      [
        "p",
        {},
        "Blockquote paragraph 1"
      ]
    ]
  ]
}
```

## HTML

```html
<blockquote attr="value">
  <p>Blockquote paragraph 1</p>
</blockquote>
```

## Markdown

```md
::blockquote{attr="value"}
> Blockquote paragraph 1
::
```
