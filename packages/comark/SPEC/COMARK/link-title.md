## Input

```md
[link](https://example.com "title"){target="_blank"}

[link](/docs "A title"){.btn rel="noopener"}

[link](/a){title=""}

[link](/a "[1,2]")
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
          "title": "title",
          "target": "_blank"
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
          "href": "/docs",
          "title": "A title",
          "class": "btn",
          "rel": "noopener"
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
          "href": "/a",
          "title": ""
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
          "href": "/a",
          "title": [
            1,
            2
          ]
        },
        "link"
      ]
    ]
  ]
}
```

## HTML

```html
<p><a href="https://example.com" title="title" target="_blank">link</a></p>
<p><a href="/docs" title="A title" class="btn" rel="noopener">link</a></p>
<p><a href="/a" title="">link</a></p>
<p><a href="/a" title="[1,2]">link</a></p>
```

## Markdown

```md
[link](https://example.com "title"){target="_blank"}

[link](/docs "A title"){.btn rel="noopener"}

[link](/a){title=""}

[link](/a){title="[1,2]"}
```
