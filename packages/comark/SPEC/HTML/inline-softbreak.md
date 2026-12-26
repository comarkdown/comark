## Input

```md
Made with <b>care and
patience</b> by us.
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "p",
      {},
      "Made with ",
      [
        "b",
        {
          "$": {
            "html": 1,
            "block": 0
          }
        },
        "care and\npatience"
      ],
      " by us."
    ]
  ]
}
```

## HTML

```html
<p>
  Made with <b>care and
  patience</b> by us.
</p>
```

## Markdown

```md
Made with <b>care and
patience</b> by us.
```
