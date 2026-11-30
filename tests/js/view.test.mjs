import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { JSDOM } from 'jsdom';

let dom;
let importCount = 0;

const tocMarkup = ( attributes = '' ) =>
	`<div class="unitone-toc" data-id="toc" data-unitone-toc-headings="h2,h3,h4" ${ attributes }><div class="contents-outline"></div></div>`;

async function initialize( content, { header = '', beforeInit } = {} ) {
	dom = new JSDOM(
		`${ header }<main class="entry-content">${ content }</main>`,
		{
			pretendToBeVisual: true,
			url: 'https://example.com/',
		}
	);
	for ( const key of [ 'window', 'document', 'NodeList', 'HTMLElement' ] ) {
		globalThis[ key ] = key === 'window' ? dom.window : dom.window[ key ];
	}
	beforeInit?.();
	await import( `../../src/blocks/toc/view.js?test=${ ++importCount }` );
	document.dispatchEvent( new window.Event( 'DOMContentLoaded' ) );
	return document;
}

afterEach( () => {
	dom?.window.close();
	for ( const key of [ 'window', 'document', 'NodeList', 'HTMLElement' ] ) {
		delete globalThis[ key ];
	}
} );

test( 'builds nested links for native and ARIA headings, preserving existing anchors', async () => {
	const doc = await initialize(
		`${ tocMarkup() }<h2 id="existing">First</h2><div role="heading" aria-level="3">Second</div><h4>Third</h4><h2>Fourth</h2><h5>Excluded</h5>`
	);
	const links = [ ...doc.querySelectorAll( '.contents-outline a' ) ];
	assert.deepEqual(
		links.map( ( link ) => link.textContent ),
		[ 'First', 'Second', 'Third', 'Fourth' ]
	);
	assert.equal( links[ 0 ].getAttribute( 'href' ), '#existing' );
	assert.ok(
		doc.querySelector( '.contents-outline > ol > li > ol > li > ol > li' )
	);
	for ( const link of links ) {
		assert.ok( doc.querySelector( link.getAttribute( 'href' ) ) );
	}
} );

test( 'excludes hidden headings and hidden ancestors', async () => {
	const doc = await initialize(
		`${ tocMarkup() }<h2>Visible</h2><h3 style="display:none">Hidden</h3><div style="visibility:hidden"><h2>Hidden parent</h2></div>`
	);
	assert.deepEqual(
		[ ...doc.querySelectorAll( '.contents-outline a' ) ].map(
			( link ) => link.textContent
		),
		[ 'Visible' ]
	);
} );

test( 'moves the TOC before the first heading when enabled', async () => {
	const doc = await initialize(
		`<p>Introduction</p><h2>First</h2>${ tocMarkup( 'data-move-to-before-1st-heading="true"' ) }`
	);
	assert.equal(
		doc.querySelector( 'h2' ).previousElementSibling,
		doc.querySelector( '.unitone-toc' )
	);
} );

test( 'waits for Core tabs and moves the TOC outside the tab panels', async () => {
	const doc = await initialize(
		`<div class="wp-block-tabs" data-wp-interactive="core/tabs">
			<div class="wp-block-tab-list"><button role="tab">First tab</button><button role="tab">Second tab</button></div>
			<div class="wp-block-tab-panels">
				<div class="wp-block-tab-panel" hidden><h2>First</h2></div>
				<div class="wp-block-tab-panel" hidden><h2>Second</h2></div>
			</div>
		</div>${ tocMarkup( 'data-move-to-before-1st-heading="true"' ) }`
	);
	const toc = doc.querySelector( '.unitone-toc' );
	const tabs = doc.querySelector( '.wp-block-tabs' );
	assert.equal( toc.hasAttribute( 'data-initialized' ), false );

	tabs.querySelectorAll( '.wp-block-tab-panel' )[ 1 ].removeAttribute( 'hidden' );
	tabs.querySelectorAll( '[role="tab"]' )[ 1 ].setAttribute(
		'aria-selected',
		'true'
	);
	await Promise.resolve();

	assert.equal( toc.nextElementSibling, tabs );
	assert.equal( toc.querySelector( '.contents-outline a' ).textContent, 'Second' );
} );

test( 'omits inline math annotations from labels while preserving headings and anchors', async () => {
	const doc = await initialize(
		`${ tocMarkup() }<h2 id="solving">Solving <math><semantics><msup><mi>x</mi><mn>2</mn></msup><annotation encoding="application/x-tex">x^2</annotation></semantics></math></h2>`
	);
	const link = doc.querySelector( '.contents-outline a' );
	assert.equal( link.textContent, 'Solving x2' );
	assert.equal( link.getAttribute( 'href' ), '#solving' );
	assert.equal( doc.querySelector( 'math annotation' ).textContent, 'x^2' );
} );

test( 'removes the TOC when no matching heading exists', async () => {
	const doc = await initialize( `${ tocMarkup() }<h5>Excluded</h5>` );
	assert.equal( doc.querySelector( '.unitone-toc' ), null );
} );

test( 'ignores a TOC without its required identifier', async () => {
	const doc = await initialize(
		`${ tocMarkup().replace( 'data-id="toc"', '' ) }<h2>First</h2>`
	);
	assert.equal(
		doc.querySelector( '.unitone-toc' ).hasAttribute( 'data-initialized' ),
		false
	);
} );

test( 'includes the sticky header height in anchor scroll padding', async () => {
	const doc = await initialize( `${ tocMarkup() }<h2>First</h2>`, {
		header: '<header class="site-header"><div data-unitone-layout="-position:sticky"></div></header>',
		beforeInit() {
			document.documentElement.style.scrollPaddingTop = '20px';
			Object.defineProperty(
				document.querySelector( '.site-header div' ),
				'offsetHeight',
				{ value: 60 }
			);
		},
	} );
	assert.equal( doc.documentElement.style.scrollPaddingTop, '80px' );
} );

test( 'updates the current item after scrolling', async () => {
	let secondTop = 1000;
	const doc = await initialize(
		`${ tocMarkup() }<h2>First</h2><h2>Second</h2>`,
		{
			beforeInit() {
				const headings = document.querySelectorAll( 'h2' );
				headings[ 0 ].getBoundingClientRect = () => ( { top: 0 } );
				headings[ 1 ].getBoundingClientRect = () => ( {
					top: secondTop,
				} );
			},
		}
	);
	const nextFrame = () =>
		new Promise( ( resolve ) => window.requestAnimationFrame( resolve ) );
	await nextFrame();
	assert.equal(
		doc.querySelector( '[data-is-current] > a' ).textContent,
		'First'
	);
	secondTop = 100;
	window.dispatchEvent( new window.Event( 'scroll' ) );
	await nextFrame();
	assert.equal(
		doc.querySelector( '[data-is-current] > a' ).textContent,
		'Second'
	);
	assert.equal( doc.querySelectorAll( '[data-is-current]' ).length, 1 );
} );

test( 'refreshes the current item when tab panels open or close without changing the links', async () => {
	const doc = await initialize(
		`${ tocMarkup() }
		<div class="wp-block-tab-panel" style="display:block"><h2 id="first">First</h2></div>
		<div class="wp-block-tab-panel" style="display:block" hidden="until-found"><h2 id="second">Second</h2></div>`
	);
	await new Promise( ( resolve ) => window.requestAnimationFrame( resolve ) );
	const current = () => doc.querySelector( '[data-is-current] > a' );
	const panels = doc.querySelectorAll( '.wp-block-tab-panel' );
	const links = [ ...doc.querySelectorAll( '.contents-outline a' ) ];

	assert.deepEqual(
		links.map( ( link ) => link.getAttribute( 'href' ) ),
		[ '#first', '#second' ]
	);
	assert.equal( current(), links[ 0 ] );

	panels[ 0 ].setAttribute( 'hidden', 'until-found' );
	panels[ 1 ].removeAttribute( 'hidden' );
	await Promise.resolve();

	assert.equal( current(), links[ 1 ] );
	assert.deepEqual(
		[ ...doc.querySelectorAll( '.contents-outline a' ) ],
		links
	);
} );
