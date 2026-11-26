+++
date = '{{ .Date }}'
draft = true
title = '{{ replace .File.ContentBaseName "-" " " | title }}'
# slug 决定文章 URL（/posts/<slug>/）。不写则用标题生成，
# 中文标题会变成 %E4%BD%A0 这种编码，建议手动指定英文 slug。
# slug = 'my-post-name'
+++