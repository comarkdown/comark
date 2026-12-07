## Input

```md
1. ```bash
   npm install
   npm test
   ```
2. next
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "ol",
      {},
      [
        "li",
        {},
        [
          "pre",
          {
            "language": "bash"
          },
          [
            "code",
            {
              "class": "language-bash"
            },
            "npm install\nnpm test"
          ]
        ]
      ],
      [
        "li",
        {},
        "next"
      ]
    ]
  ]
}
```

## HTML

```html
<ol>
  <li>
    <pre data-language="bash"><code class="language-bash">npm install
    npm test</code></pre>
  </li>
  <li>next</li>
</ol>
```

## Markdown

```md
1. ```bash
   npm install
   npm test
   ```
2. next
```
