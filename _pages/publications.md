---
layout: archive
title: "Publications"
permalink: /publications/
author_profile: true
# the papers themselves are in _data/publications.yml
---

{% if site.author.googlescholar %}
  <div>You can also find my publications on <a href="{{site.author.googlescholar}}">my Google Scholar profile</a>.</div>
{% endif %}

## Preprints

{% include publication-list.html type="preprint" %}

## Peer-reviewed publications

{% include publication-list.html type="article" %}

## Dissertation

{% include publication-list.html type="dissertation" %}
