function createItemElement(item, feedData, categories) {
    const li = document.createElement('li');
    li.className = 'item';

    // Header div
    const header = document.createElement('div');
    header.className = 'item-header';

    // Feed home link
    let feedTitleContainer = header;
    if (feedData.feedHomeLink) {
        const feedPageLink = document.createElement('a');
        feedPageLink.className = 'feed-home-link';
        feedPageLink.href = feedData.feedHomeLink;
        header.appendChild(feedPageLink);
        feedTitleContainer = feedPageLink;
    }

    // Feed icon
    let icon = document.createElement('img');
    icon.className = 'feed-icon';
    icon.src = feedData.feedIcon;
    icon.alt = feedData.feedTitle ? `${feedData.feedTitle} icon` : 'Feed icon';
    feedTitleContainer.appendChild(icon);
    icon.onerror = () => {
        icon.onerror = null;
        feedTitleContainer.removeChild(icon);
    };

    // Feed title
    const feedTitle = document.createElement('span');
    feedTitle.textContent = feedData.name || feedData.feedTitle || 'Unknown Feed';
    feedTitle.className = 'feed-title';
    feedTitleContainer.appendChild(feedTitle);

    // Category tag
    if (feedData.categoriesNames) {
        const categoriesWrapper = document.createElement('div');
        categoriesWrapper.className = 'categories-wrapper';
        feedData.categoriesNames.forEach(categoryName => {
            const category = categories.find(c => c.name === categoryName);
            const tag = createCategoryTag(category);
            categoriesWrapper.appendChild(tag);
        });
        header.appendChild(categoriesWrapper);
    }

    // Score badge (if score is available)
    if (item.score !== undefined) {
        const scoreBadge = document.createElement('span');
        scoreBadge.textContent = Math.round(item.score);
        scoreBadge.className = 'score-badge';
        header.appendChild(scoreBadge);
    }

    // Append header to list item
    li.appendChild(header);

    // Image
    if (item.image) {
        const image = document.createElement('img');
        image.className = 'thumbnail';
        image.src = item.image;
        image.alt = item.title || '';
        image.onerror = () => { image.onerror = null; }
        image.addEventListener('click', () => {
            showImage(image.src, image.alt);
        });

        li.appendChild(image);
    }

    // Title as a link
    const a = document.createElement('a');
    a.href = item.link || '#';
    a.textContent = item.title || '(no title)';
    a.target = '_blank';
    a.className = 'item-title';
    li.appendChild(a);

    // Description
    if (item.description) {
        const description = document.createElement('span');
        description.className = 'description';
        // Truncate description to ~300 chars for preview
        const txt = String(item.description).replace(/<[^>]+>/g, '');
        description.textContent = txt.length > 300 ? txt.slice(0, 300) + '…' : txt;
        li.appendChild(description);
    }

    // Footer with publication date (shows relative time)
    const footer = document.createElement('div');
    footer.className = 'item-footer';
    if (item.pubDate) {
        footer.textContent = timeAgo(item.pubDate);
    }
    li.appendChild(footer);

    return li;
}

function showImage(src, alt = '') {
    const wrapper = document.getElementById('image-showcase');
    wrapper.classList.add('open');
    const img = wrapper.querySelector('img');
    img.src = src;
    img.alt = alt;
}

function hideShowcase() {
    const wrapper = document.getElementById('image-showcase');
    wrapper.classList.remove('open');
    wrapper.src = '';
    wrapper.alt = '';
}

async function load() {
    const status = document.getElementById('status');
    const list = document.getElementById('items');
    const fetchedEl = document.getElementById('fetched');

    try {
        // Fetch the feed items from the backend API
        const res = await fetch('./feed.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(await res.text());

        // Parse the JSON response
        const { fetchedAt, categories, items, feeds } = await res.json();
        status.textContent = '';
        if (fetchedAt && fetchedEl) {
            fetchedEl.textContent = `Updated ${timeAgo(fetchedAt)}`;
        } else if (fetchedEl) {
            fetchedEl.textContent = '';
        }

        // Number of feeds that failed, shown on the diagnosis icon
        const errorsCount = feeds.filter(feed => feed.error).length;
        if (errorsCount) {
            document.getElementById('errors-count').textContent = errorsCount;
        }

        // Create and append list items for each feed item
        items.forEach(item => {
            const feed = feeds.find(f => f.feedData.url === item.feedUrl) || { feedData: {} };
            const li = createItemElement(item, feed.feedData, categories);
            list.appendChild(li);
        });
    } catch (err) {
        status.textContent = 'Failed to load feed items';
        console.error(err);
    }
}

window.addEventListener('DOMContentLoaded', () => {
    // clicking the backdrop or image closes the showcase
    const wrapper = document.getElementById('image-showcase');
    wrapper.addEventListener('click', () => hideShowcase());

    // allow Escape to close showcase
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') hideShowcase();
    });

    // Load content
    load();
});
