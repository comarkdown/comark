## Input

```md
# [Draft]{.tag}

## :badge[new]

### :icon{name="a"}
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "h1",
      {
        "id": "draft"
      },
      [
        "span",
        {
          "class": "tag"
        },
        "Draft"
      ]
    ],
    [
      "h2",
      {
        "id": "new"
      },
      [
        "badge",
        {},
        "new"
      ]
    ],
    [
      "h3",
      {},
      [
        "icon",
        {
          "name": "a"
        }
      ]
    ]
  ]
}
```

## HTML

```html
<h1 id="draft"><span class="tag">Draft</span></h1>
<h2 id="new">
  <badge>
    new
  </badge>
</h2>
<h3>
  <icon name="a"></icon>
</h3>
```

## Markdown

```md
# [Draft]{.tag}

## :badge[new]

### :icon{name="a"}
```

## Markdown HTML

```md
# <span class="tag">Draft</span>

<badge>

new

</badge>
---

### <icon name="a"></icon>
```
