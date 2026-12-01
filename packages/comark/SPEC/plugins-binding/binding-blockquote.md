---
options:
  plugins:
    - binding
---

## Input

```md
---
author:
  name: Rumi
---

> Quote from {{ frontmatter.author.name || anonymous }}.
```

## AST

```json
{
  "frontmatter": {
    "author": {
      "name": "Rumi"
    }
  },
  "meta": {},
  "nodes": [
    [
      "blockquote",
      {},
      [
        "p",
        {},
        "Quote from ",
        [
          "binding",
          {
            ":value": "frontmatter.author.name",
            "defaultValue": "anonymous"
          }
        ],
        "."
      ]
    ]
  ]
}
```

## HTML

```html
<blockquote>
  <p>
    Quote from Rumi.
  </p>
</blockquote>
```

## Markdown

```md
---
author:
  name: Rumi
---

> Quote from {{ frontmatter.author.name || anonymous }}.
```
