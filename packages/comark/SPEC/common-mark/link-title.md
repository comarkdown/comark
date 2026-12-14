## Input

```md
[link](https://example.com "title")

[link](https://example.com "it's \"quoted\"")

[link](https://example.com 'say "hi"')

[https://example.com](https://example.com "Example")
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
      [
        "a",
        {
          "href": "https://example.com",
          "title": "title"
        },
        "link"
      ]
    ],
    [
      "p",
      {},
      [
        "a",
        {
          "href": "https://example.com",
          "title": "it's \"quoted\""
        },
        "link"
      ]
    ],
    [
      "p",
      {},
      [
        "a",
        {
          "href": "https://example.com",
          "title": "say \"hi\""
        },
        "link"
      ]
    ],
    [
      "p",
      {},
      [
        "a",
        {
          "href": "https://example.com",
          "title": "Example"
        },
        "https://example.com"
      ]
    ]
  ]
}
```

## HTML

```html
<p><a href="https://example.com" title="title">link</a></p>
<p><a href="https://example.com" title="it's &quot;quoted&quot;">link</a></p>
<p><a href="https://example.com" title="say &quot;hi&quot;">link</a></p>
<p><a href="https://example.com" title="Example">https://example.com</a></p>
```

## Markdown

```md
[link](https://example.com "title")

[link](https://example.com "it's \"quoted\"")

[link](https://example.com "say \"hi\"")

[https://example.com](https://example.com "Example")
```
