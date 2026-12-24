// Graph tab: force-directed graph (D3) of all Markdown notes of the active
// source. Nodes are notes and edges are note-to-note links (Markdown links to
// .md and wikilinks). The panel menu switches between an undirected graph and
// a digraph. Interactions, Capacities-style:
//   - click a node        -> open the note in a new Markdown tab
//   - double-click a node -> centre the view on it
//   - drag a node         -> move it (the simulation keeps running)
//   - drag the background -> pan, mouse wheel -> zoom
//   - hover a node        -> highlight it and its neighbours
window.TD = window.TD || {};

TD.graphTab = (function () {
    // Run async tasks with a bounded number of concurrent workers.
    function mapLimit(items, limit, worker) {
        var results = new Array(items.length);
        var next = 0;
        function runOne() {
            if (next >= items.length) {
                return Promise.resolve();
            }
            var i = next++;
            return Promise.resolve(worker(items[i], i)).then(function (r) {
                results[i] = r;
            }).then(runOne);
        }
        var runners = [];
        for (var k = 0; k < Math.min(limit, items.length); k++) {
            runners.push(runOne());
        }
        return Promise.all(runners).then(function () { return results; });
    }

    function hashHue(str) {
        var h = 0;
        for (var i = 0; i < str.length; i++) {
            h = (h * 31 + str.charCodeAt(i)) & 0xffffffff;
        }
        return Math.abs(h) % 360;
    }

    // Top-level folder of a root-relative path ('' for files at the root).
    function folderOf(path) {
        var idx = path.indexOf('/');
        return idx === -1 ? '' : path.slice(0, idx);
    }

    // Directed radius follows unique outgoing links; undirected radius uses
    // the degree calculated from unique undirected edges.
    function nodeRadius(d) {
        return 7 + Math.min(9, Math.sqrt(d.degree) * 2.5);
    }

    // Build edges from the loaded nodes. Directed mode keeps one arc per
    // ordered pair. Undirected mode canonicalises each unordered pair, so
    // reciprocal links collapse into one edge and duplicate links are ignored.
    function buildEdges(nodes, directed) {
        var byId = new Map();
        var edgeSet = new Set();
        var edges = [];
        nodes.forEach(function (n) {
            byId.set(n.id, n);
            n.outDegree = 0;
            n.inDegree = 0;
            n.degree = 0;
        });
        nodes.forEach(function (n) {
            n.links.forEach(function (target) {
                var sourceId = n.id;
                var targetId = target;
                if (!directed && sourceId > targetId) {
                    sourceId = target;
                    targetId = n.id;
                }
                // JSON avoids collisions between paths and a delimiter character.
                var key = JSON.stringify([sourceId, targetId]);
                if (edgeSet.has(key)) {
                    return;
                }
                edgeSet.add(key);
                edges.push({
                    source: sourceId,
                    target: targetId,
                    sourceId: sourceId,
                    targetId: targetId,
                    reciprocal: false
                });
            });
        });
        edges.forEach(function (e) {
            var sourceNode = byId.get(e.sourceId);
            var targetNode = byId.get(e.targetId);
            if (directed) {
                e.reciprocal = e.sourceId !== e.targetId &&
                    edgeSet.has(JSON.stringify([e.targetId, e.sourceId]));
                sourceNode.outDegree += 1;
                targetNode.inDegree += 1;
            } else {
                // A self-loop contributes two to the undirected degree.
                sourceNode.degree += 1;
                targetNode.degree += 1;
            }
        });
        if (directed) {
            // Preserve the existing layout: radius follows unique outgoing links.
            nodes.forEach(function (n) {
                n.degree = n.outDegree;
            });
        }
        return edges;
    }

    function buildDirectedEdges(nodes) {
        return buildEdges(nodes, true);
    }

    function buildUndirectedEdges(nodes) {
        return buildEdges(nodes, false);
    }

    // Hover uses the same neighbourhood in both modes: both incoming and
    // outgoing notes are relevant in a digraph, regardless of arrow direction.
    function neighboursOf(id, edges) {
        var set = new Set([id]);
        edges.forEach(function (e) {
            if (e.sourceId === id) {
                set.add(e.targetId);
            }
            if (e.targetId === id) {
                set.add(e.sourceId);
            }
        });
        return set;
    }

    function unitVector(x, y, fallbackX, fallbackY) {
        var length = Math.sqrt(x * x + y * y);
        if (length < 0.001) {
            return { x: fallbackX, y: fallbackY };
        }
        return { x: x / length, y: y / length };
    }

    // Trim endpoints to the node boundaries so a directed arrowhead remains
    // visible. Reciprocal arcs use opposite curves; self-links use a loop.
    function edgePath(d) {
        var source = d.source;
        var target = d.target;
        var sourceId = d.sourceId || source.id;
        var targetId = d.targetId || target.id;
        if (sourceId === targetId) {
            var loopRadius = nodeRadius(source) + 4;
            var loopOffset = loopRadius + 18;
            return 'M ' + source.x + ' ' + (source.y - loopRadius) +
                ' C ' + (source.x + loopOffset) + ' ' + (source.y - loopRadius) +
                ' ' + (source.x + loopOffset) + ' ' + (source.y + loopRadius) +
                ' ' + source.x + ' ' + (source.y + loopRadius);
        }

        var dx = target.x - source.x;
        var dy = target.y - source.y;
        var distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < 0.001) {
            // Coincident initial positions still need a finite, stable path.
            var angle = (hashHue(sourceId + '→' + targetId) % 360) * Math.PI / 180;
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            distance = 1;
        }
        var ux = dx / distance;
        var uy = dy / distance;
        var curve = d.reciprocal ? Math.max(36, distance * 0.22) : 0;
        var controlX = (source.x + target.x) / 2 - uy * curve;
        var controlY = (source.y + target.y) / 2 + ux * curve;
        var startDirection = unitVector(controlX - source.x, controlY - source.y, ux, uy);
        var endDirection = unitVector(controlX - target.x, controlY - target.y, -ux, -uy);
        var sourceRadius = nodeRadius(source) + 3;
        var targetRadius = nodeRadius(target) + 4;
        var startX = source.x + startDirection.x * sourceRadius;
        var startY = source.y + startDirection.y * sourceRadius;
        var endX = target.x + endDirection.x * targetRadius;
        var endY = target.y + endDirection.y * targetRadius;
        return 'M ' + startX + ' ' + startY +
            ' Q ' + controlX + ' ' + controlY +
            ' ' + endX + ' ' + endY;
    }

    // Detached graph UI kept alive after its tab is closed, so reopening the
    // graph tab is instant instead of re-reading every note from the source.
    var stash = null;

    function mount(panel) {
        if (stash && stash !== panel) {
            // Re-attach the stashed graph into the new panel.
            panel.innerHTML = '';
            panel.classList.add('graph-tab-panel');
            while (stash.firstChild) {
                panel.appendChild(stash.firstChild);
            }
            var stashedView = stash._view;
            stash = null;
            return stashedView;
        }
        var destroyed = false;
        var simulation = null;
        var svg = null;
        var zoomBehaviour = null;
        var nodes = [];
        var edges = [];
        var directed = TD.getGraphDirected();
        var width = 0;
        var height = 0;

        panel.innerHTML = '';
        panel.classList.add('graph-tab-panel');

        var body = document.createElement('div');
        body.className = 'graph-body';
        var status = document.createElement('div');
        status.className = 'graph-status hidden';
        body.appendChild(status);

        // Three-dots button floating at the top right of the panel; its menu
        // holds the search box, the node/edge stats and the reload action.
        var menuBtn = document.createElement('button');
        menuBtn.type = 'button';
        menuBtn.className = 'icon-btn panel-menu-btn';
        menuBtn.title = TD.t('panel.tools');
        menuBtn.innerHTML = '<span class="ic">' + TD.icons.dots + '</span>';
        var menu = document.createElement('div');
        menu.className = 'panel-menu context-menu hidden';
        var search = document.createElement('input');
        search.type = 'text';
        search.className = 'pm-search';
        search.placeholder = TD.t('graph.searchPh');
        var typeSeg = document.createElement('div');
        typeSeg.className = 'seg graph-type';
        typeSeg.setAttribute('role', 'group');
        typeSeg.setAttribute('aria-label', TD.t('graph.type'));
        typeSeg.title = TD.t('graph.type');
        var undirectedBtn = document.createElement('button');
        undirectedBtn.type = 'button';
        undirectedBtn.textContent = TD.t('graph.undirected');
        var directedBtn = document.createElement('button');
        directedBtn.type = 'button';
        directedBtn.textContent = TD.t('graph.directed');
        typeSeg.appendChild(undirectedBtn);
        typeSeg.appendChild(directedBtn);
        var stats = document.createElement('span');
        stats.className = 'pm-stats';
        var reloadItem = document.createElement('button');
        reloadItem.type = 'button';
        reloadItem.className = 'pm-item';
        reloadItem.innerHTML = '<span class="ic">' + TD.icons.reload + '</span> ' + TD.t('note.reload');
        reloadItem.title = 'Volver a leer todas las notas desde la fuente actual';
        menu.appendChild(search);
        menu.appendChild(typeSeg);
        menu.appendChild(stats);
        menu.appendChild(reloadItem);

        panel.appendChild(body);
        panel.appendChild(menuBtn);
        panel.appendChild(menu);

        function onDocClick() { menu.classList.add('hidden'); }
        document.addEventListener('click', onDocClick);
        menuBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var opening = TD.ui.toggleContextMenu(menu);
            if (opening) {
                search.focus();
            }
        });
        menu.addEventListener('click', function (ev) { ev.stopPropagation(); });

        function showStatus(msg, isError) {
            if (!msg) {
                status.classList.add('hidden');
                return;
            }
            status.textContent = msg;
            status.classList.toggle('error', !!isError);
            status.classList.remove('hidden');
        }

        function syncTypeButtons() {
            undirectedBtn.classList.toggle('active', !directed);
            directedBtn.classList.toggle('active', directed);
            undirectedBtn.setAttribute('aria-pressed', String(!directed));
            directedBtn.setAttribute('aria-pressed', String(directed));
        }

        function rebuildEdges() {
            edges = directed ? buildDirectedEdges(nodes) : buildUndirectedEdges(nodes);
            var statsKey = directed ? 'graph.stats' : 'graph.statsUndirected';
            stats.textContent = TD.t(statsKey, { nodes: nodes.length, edges: edges.length });
        }

        function setGraphType(nextDirected) {
            var value = !!nextDirected;
            if (value === directed) {
                syncTypeButtons();
                return;
            }
            directed = value;
            TD.setGraphDirected(directed);
            syncTypeButtons();
            // Reuse the loaded nodes and their positions; do not read the source.
            rebuildEdges();
            draw();
        }

        // Read every note and extract its links; build nodes and edges.
        async function build() {
            var src = TD.sources.get();
            if (!src) {
                showStatus(TD.t('graph.noSource'), true);
                return;
            }
            showStatus(TD.t('graph.loading'));
            var noteFiles = await src.listNotes(true);
            var notePaths = new Set(noteFiles.map(function (f) { return f.path; }));
            var texts = await mapLimit(noteFiles, 8, function (f) {
                return src.readText(f.path, true).then(function (t) {
                    return { path: f.path, text: t };
                }).catch(function () {
                    return { path: f.path, text: '' }; // unreadable note: still a node
                });
            });
            if (destroyed) {
                return;
            }
            nodes = noteFiles.map(function (f) {
                var t = texts.find(function (x) { return x.path === f.path; });
                var links = TD.links.noteLinks(f.path, t.text, notePaths);
                return {
                    id: f.path,
                    label: TD.links.basename(f.path).replace(/\.md$/i, ''),
                    folder: folderOf(f.path),
                    links: links
                };
            });
            rebuildEdges();
            showStatus(null);
            draw();
        }

        function centerOn(d) {
            if (!svg || !zoomBehaviour) {
                return;
            }
            var t = d3.zoomTransform(svg.node());
            var k = t.k;
            var x = width / 2 - d.x * k;
            var y = height / 2 - d.y * k;
            svg.transition().duration(400).call(
                zoomBehaviour.transform,
                d3.zoomIdentity.translate(x, y).scale(k)
            );
        }

        function draw() {
            // Redrawing for a type change or reload must not accumulate handlers.
            if (panel._graphRO) {
                panel._graphRO.disconnect();
                panel._graphRO = null;
            }
            if (panel._graphOnResize) {
                window.removeEventListener('resize', panel._graphOnResize);
                panel._graphOnResize = null;
            }
            if (simulation) {
                simulation.stop();
            }
            body.querySelectorAll('svg').forEach(function (s) { s.remove(); });

            var rect = body.getBoundingClientRect();
            width = Math.max(200, rect.width);
            height = Math.max(200, rect.height);

            svg = d3.select(body).append('svg')
                .attr('class', 'graph-svg')
                .attr('width', width)
                .attr('height', height);

            if (directed) {
                var marker = svg.append('defs').append('marker')
                    .attr('id', 'graph-arrowhead')
                    .attr('viewBox', '0 0 10 10')
                    .attr('refX', 10)
                    .attr('refY', 5)
                    .attr('markerWidth', 6)
                    .attr('markerHeight', 6)
                    .attr('markerUnits', 'userSpaceOnUse')
                    .attr('orient', 'auto');
                marker.append('path')
                    .attr('d', 'M 0 0 L 10 5 L 0 10 z')
                    .attr('class', 'edge-arrowhead');
            }

            var g = svg.append('g').attr('class', 'zoom-layer');

            // Pan/zoom on the background only (not when starting on a node).
            zoomBehaviour = d3.zoom()
                .scaleExtent([0.15, 4])
                .filter(function (event) {
                    return !event.target.closest || !event.target.closest('.node');
                })
                .on('zoom', function (event) {
                    g.attr('transform', event.transform);
                });
            svg.call(zoomBehaviour);

            var link = g.append('g').attr('class', 'edges')
                .selectAll('path')
                .data(edges)
                .join('path')
                .attr('class', 'edge');
            if (directed) {
                link.attr('marker-end', 'url(#graph-arrowhead)');
            }

            var node = g.append('g').attr('class', 'nodes')
                .selectAll('g')
                .data(nodes)
                .join('g')
                .attr('class', 'node');

            node.append('circle')
                .attr('r', nodeRadius)
                .style('fill', function (d) { return 'hsl(' + hashHue(d.folder || '(raíz)') + ' 62% 55%)'; });

            node.append('text')
                .attr('class', 'node-label')
                .attr('dy', function (d) { return nodeRadius(d) + 12; })
                .text(function (d) { return d.label; });

            // Hover: highlight the node and its neighbours.
            node.on('mouseover', function (event, d) {
                var near = neighboursOf(d.id, edges);
                node.classed('dim', function (n) { return !near.has(n.id); });
                link.classed('dim', function (e) {
                    return e.sourceId !== d.id && e.targetId !== d.id;
                });
            }).on('mouseout', function () {
                node.classed('dim', false);
                link.classed('dim', false);
            });

            // Click opens the note (d3-drag suppresses the click after a real drag).
            node.on('click', function (event, d) {
                TD.tabs.openNote(d.id);
            });

            // Double-click centres the view on the node.
            node.on('dblclick', function (event, d) {
                event.stopPropagation();
                centerOn(d);
            });

            // Drag a node to move it.
            node.call(d3.drag()
                .on('start', function (event, d) {
                    if (!event.active) {
                        simulation.alphaTarget(0.3).restart();
                    }
                    d.fx = d.x;
                    d.fy = d.y;
                })
                .on('drag', function (event, d) {
                    d.fx = event.x;
                    d.fy = event.y;
                })
                .on('end', function (event, d) {
                    if (!event.active) {
                        simulation.alphaTarget(0);
                    }
                    d.fx = null;
                    d.fy = null;
                }));

            simulation = d3.forceSimulation(nodes)
                .force('link', d3.forceLink(edges).id(function (d) { return d.id; }).distance(90))
                .force('charge', d3.forceManyBody().strength(-260))
                .force('center', d3.forceCenter(width / 2, height / 2))
                .force('collide', d3.forceCollide().radius(function (d) { return nodeRadius(d) + 14; }));

            simulation.on('tick', function () {
                link.attr('d', edgePath);
                node.attr('transform', function (d) { return 'translate(' + d.x + ',' + d.y + ')'; });
            });

            // Keep the layout centred when the panel is resized.
            var onResize = function () {
                if (destroyed) {
                    return;
                }
                var r = body.getBoundingClientRect();
                width = Math.max(200, r.width);
                height = Math.max(200, r.height);
                svg.attr('width', width).attr('height', height);
                if (simulation) {
                    simulation.force('center').x(width / 2).y(height / 2);
                    simulation.alpha(0.3).restart();
                }
            };
            if (window.ResizeObserver) {
                var ro = new ResizeObserver(onResize);
                ro.observe(body);
                panel._graphRO = ro;
            }
            window.addEventListener('resize', onResize);
            panel._graphOnResize = onResize;
        }

        // Search: highlight matches, dim the rest; Enter centres the first one.
        search.addEventListener('input', function () {
            var q = search.value.trim().toLowerCase();
            if (!q || !nodes.length) {
                if (svg) {
                    svg.selectAll('.node').classed('match', false).classed('dim', false);
                    svg.selectAll('.edge').classed('dim', false);
                }
                return;
            }
            svg.selectAll('.node').each(function (d) {
                var hit = d.label.toLowerCase().indexOf(q) !== -1 || d.id.toLowerCase().indexOf(q) !== -1;
                d3.select(this).classed('match', hit).classed('dim', !hit);
            });
            svg.selectAll('.edge').classed('dim', true);
        });
        search.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
                var q = search.value.trim().toLowerCase();
                var match = nodes.find(function (d) {
                    return d.label.toLowerCase().indexOf(q) !== -1;
                });
                if (match && match.x !== undefined) {
                    centerOn(match);
                }
            }
        });

        undirectedBtn.addEventListener('click', function () { setGraphType(false); });
        directedBtn.addEventListener('click', function () { setGraphType(true); });
        syncTypeButtons();

        reloadItem.addEventListener('click', function () { menu.classList.add('hidden'); build().catch(function (err) { showStatus(err.message, true); }); });

        build().catch(function (err) {
            showStatus(err.message, true);
        });

        var view = {
            destroy: function () {
                // Do not tear the graph down: tabs.js detaches the panel right
                // after this call, so stash it (DOM, listeners and the settled
                // simulation all stay alive) and let the next mount() re-attach
                // it instantly.
                document.removeEventListener('click', onDocClick);
                stash = panel;
                stash._view = view;
            }
        };
        return view;
    }

    // Drop a stashed graph (e.g. when the note source changes).
    function reset() {
        stash = null;
    }

    return { mount: mount, reset: reset };
})();
