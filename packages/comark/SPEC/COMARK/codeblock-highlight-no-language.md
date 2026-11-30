## Input

```md
```{1,3-4}
code
```
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "pre",
      {
        "highlights": [
          1,
          3,
          4
        ]
      },
      [
        "code",
        {},
        "code"
      ]
    ]
  ]
}
```

## HTML

```html
<pre data-highlights="[1,3,4]"><code>code</code></pre>
```

## Markdown

```md
``` {1,3-4}
code
```
```
