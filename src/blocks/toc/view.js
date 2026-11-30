import ContentsOutline from '@inc2734/contents-outline';

const tabPanelSelector = '.wp-block-tab-panel';

function observeTabPanels( toc, headings, outline ) {
	if ( ! outline.refreshCurrent ) {
		return;
	}

	const panels = new Set();
	for ( const heading of headings ) {
		let panel = heading.closest( tabPanelSelector );
		while ( panel && ! panels.has( panel ) ) {
			panels.add( panel );
			panel = panel.parentElement?.closest( tabPanelSelector );
		}
	}
	if ( ! panels.size ) {
		return;
	}

	const observer = new window.MutationObserver( () => {
		if ( ! toc.isConnected ) {
			observer.disconnect();
			return;
		}
		outline.refreshCurrent();
	} );
	for ( const panel of panels ) {
		observer.observe( panel, { attributeFilter: [ 'hidden' ] } );
	}
}

function updateMathLabels( toc, headings ) {
	const labels = new Map();
	for ( const heading of headings ) {
		if ( ! heading.id || ! heading.querySelector( 'math annotation' ) ) {
			continue;
		}

		const copy = heading.cloneNode( true );
		copy.querySelectorAll( 'math annotation' ).forEach( ( annotation ) => {
			annotation.remove();
		} );
		labels.set(
			`#${ encodeURI( heading.id ) }`,
			copy.textContent.replace( /[\n\r]/g, '' )
		);
	}

	if ( labels.size ) {
		toc.querySelectorAll( '.contents-outline a' ).forEach( ( link ) => {
			const label = labels.get( link.getAttribute( 'href' ) );
			if ( label !== undefined ) {
				link.textContent = label;
			}
		} );
	}
}

function initializeTocs( entryContent, tocs, tabBlocks ) {
	let hasToc = false;

	tocs.forEach( ( toc ) => {
		const id = toc.getAttribute( 'data-id' );
		if ( ! id ) {
			return;
		}

		const headingsString = toc.getAttribute( 'data-unitone-toc-headings' );
		if ( ! headingsString ) {
			return;
		}

		const headingsSelector = headingsString
			.split( ',' )
			.map( ( selector ) => {
				const heading = selector.trim();
				const match = heading.match( /^h([1-6])$/i );

				return match
					? `${ heading },[role="heading"][aria-level="${ match[ 1 ] }"]`
					: heading;
			} )
			.join( ',' );

		const headings = [
			...entryContent.querySelectorAll( headingsSelector ),
		];

		const moveToBefore1stHeading =
			'true' === toc.getAttribute( 'data-move-to-before-1st-heading' );
		let moveTo;
		if ( moveToBefore1stHeading && tabBlocks.length ) {
			moveTo = headings.map( ( heading ) => {
				const tabs = tabBlocks.find( ( block ) =>
					block.contains( heading )
				);
				return ( tabs ?? heading ).parentElement;
			} );
		}

		const outline = new ContentsOutline( toc, {
			headings,
			moveToBefore1stHeading,
			moveTo,
			isCurrentHeadingCandidate: ( heading ) =>
				! heading.closest( `${ tabPanelSelector }[hidden]` ),
		} );
		updateMathLabels( toc, headings );
		observeTabPanels( toc, headings, outline );

		hasToc = true;
	} );

	if ( hasToc ) {
		const html = document.querySelector( 'html' );
		const htmlStyle = window.getComputedStyle( html );
		const defaultScrollPaddingTop =
			parseInt( htmlStyle.getPropertyValue( 'scroll-padding-top' ) ) || 0;
		let offset = defaultScrollPaddingTop;

		// Deprecated
		const headerV1 = document.querySelector(
			'.site-header.-header-position\\:fixed'
		);
		if ( !! headerV1 ) {
			offset += headerV1.offsetHeight;
		}

		const headerV2 = document.querySelector(
			'.site-header :is([data-unitone-layout~="-position:sticky"], [data-unitone-layout~="-position:sticky-top-admin-bar"], [data-unitone-layout~="-position:fixed"], [data-unitone-layout~="-position:fixed-top-admin-bar"])'
		);
		if ( !! headerV2 ) {
			offset += headerV2.offsetHeight;
		}

		if ( defaultScrollPaddingTop < offset ) {
			html.style.scrollPaddingTop = `${ offset }px`;
		}
	}
}

document.addEventListener( 'DOMContentLoaded', () => {
	const entryContent = document.querySelector( '.entry-content' );
	const tocs = document.querySelectorAll( '.unitone-toc' );
	if ( ! entryContent || ! tocs.length ) {
		return;
	}

	const tabBlocks = [ ...entryContent.querySelectorAll( '.wp-block-tabs' ) ];
	const interactiveTabs = tabBlocks.filter( ( tabs ) =>
		tabs.matches( '[data-wp-interactive="core/tabs"]' )
	);
	const tabsAreReady = () =>
		interactiveTabs.every( ( tabs ) =>
			tabs.querySelector(
				':scope > .wp-block-tab-list [aria-selected="true"]'
			)
		);
	const initialize = () => initializeTocs( entryContent, tocs, tabBlocks );
	if ( tabsAreReady() ) {
		initialize();
		return;
	}

	const finish = () => {
		observer.disconnect();
		window.clearTimeout( timeout );
		initialize();
	};
	const observer = new window.MutationObserver( () => {
		if ( tabsAreReady() ) {
			finish();
		}
	} );
	// Fall back if Core's tab scripts fail to initialize.
	const timeout = window.setTimeout( finish, 1000 );
	interactiveTabs.forEach( ( tabs ) => {
		observer.observe( tabs, {
			subtree: true,
			attributeFilter: [ 'aria-selected' ],
		} );
	} );
} );
