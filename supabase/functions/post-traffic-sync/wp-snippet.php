<?php
/**
 * Independent Analytics reader for the name-audit traffic report.
 *
 * Paste this into WPCode (Code Snippets > Add Snippet > Add Your Custom Code,
 * type "PHP Snippet"), save and activate. It adds ONE read-only endpoint:
 *
 *   GET /wp-json/cnw-traffic/v1/views?start=YYYY-MM-DD&end=YYYY-MM-DD&page=1&per_page=2000
 *
 * It returns per-post view and visitor counts from the Independent Analytics
 * tables. It never writes anything and requires an editor-level login
 * (the existing application password is enough).
 */

add_action( 'rest_api_init', function () {
	register_rest_route( 'cnw-traffic/v1', '/views', array(
		'methods'             => 'GET',
		'permission_callback' => function () { return current_user_can( 'edit_posts' ); },
		'callback'            => 'cnw_traffic_views',
	) );
} );

function cnw_traffic_find_tables() {
	global $wpdb;
	$tables = $wpdb->get_col( 'SHOW TABLES' );
	$views = null; $resources = null;
	foreach ( $tables as $t ) {
		$l = strtolower( $t );
		if ( strpos( $l, 'iawp' ) === false && strpos( $l, 'independent_analytics' ) === false ) {
			continue;
		}
		if ( ! $views && substr( $l, -6 ) === '_views' ) { $views = $t; }
		if ( ! $resources && strpos( $l, 'resource' ) !== false ) { $resources = $t; }
	}
	return array( $views, $resources );
}

function cnw_traffic_cols( $table ) {
	global $wpdb;
	$out = array();
	foreach ( (array) $wpdb->get_results( "SHOW COLUMNS FROM `$table`" ) as $c ) {
		$out[] = strtolower( $c->Field );
	}
	return $out;
}

function cnw_traffic_pick( $cols, $candidates ) {
	foreach ( $candidates as $c ) {
		if ( in_array( $c, $cols, true ) ) { return $c; }
	}
	return null;
}

function cnw_traffic_views( $request ) {
	global $wpdb;

	list( $views_table, $res_table ) = cnw_traffic_find_tables();
	if ( ! $views_table ) {
		return new WP_REST_Response( array( 'error' => 'Independent Analytics views table not found' ), 200 );
	}

	$vc       = cnw_traffic_cols( $views_table );
	$date_col = cnw_traffic_pick( $vc, array( 'viewed_at', 'created_at', 'date', 'timestamp' ) );
	$post_col = cnw_traffic_pick( $vc, array( 'post_id', 'singular_id', 'object_id' ) );
	$res_col  = cnw_traffic_pick( $vc, array( 'resource_id', 'resource' ) );
	$sess_col = cnw_traffic_pick( $vc, array( 'session_id', 'visitor_id', 'visitor_hash' ) );

	if ( ! $date_col ) {
		return new WP_REST_Response( array( 'error' => 'No date column found in ' . $views_table ), 200 );
	}

	$start    = preg_replace( '/[^0-9\-]/', '', (string) $request->get_param( 'start' ) );
	$end      = preg_replace( '/[^0-9\-]/', '', (string) $request->get_param( 'end' ) );
	$page     = max( 1, (int) $request->get_param( 'page' ) );
	$per_page = min( 5000, max( 1, (int) $request->get_param( 'per_page' ) ) );
	$offset   = ( $page - 1 ) * $per_page;
	if ( ! $start ) { $start = gmdate( 'Y-m-d', time() - 90 * DAY_IN_SECONDS ); }
	if ( ! $end )   { $end   = gmdate( 'Y-m-d' ); }

	$visitors = $sess_col ? "COUNT(DISTINCT v.`$sess_col`)" : 'COUNT(*)';

	if ( $post_col ) {
		$select = "v.`$post_col` AS post_id";
		$join   = '';
		$group  = "v.`$post_col`";
	} elseif ( $res_col && $res_table ) {
		$rc      = cnw_traffic_cols( $res_table );
		$r_id    = cnw_traffic_pick( $rc, array( 'resource_id', 'id' ) );
		$r_post  = cnw_traffic_pick( $rc, array( 'singular_id', 'post_id', 'object_id' ) );
		if ( ! $r_id || ! $r_post ) {
			return new WP_REST_Response( array( 'error' => 'Could not map views to posts in ' . $res_table ), 200 );
		}
		$select = "r.`$r_post` AS post_id";
		$join   = "INNER JOIN `$res_table` r ON r.`$r_id` = v.`$res_col`";
		$group  = "r.`$r_post`";
	} else {
		return new WP_REST_Response( array( 'error' => 'Could not find a post reference in ' . $views_table ), 200 );
	}

	$sql = $wpdb->prepare(
		"SELECT $select, COUNT(*) AS views, $visitors AS visitors
		 FROM `$views_table` v $join
		 WHERE v.`$date_col` >= %s AND v.`$date_col` < DATE_ADD(%s, INTERVAL 1 DAY)
		 GROUP BY $group
		 HAVING post_id IS NOT NULL AND post_id > 0
		 ORDER BY post_id
		 LIMIT %d OFFSET %d",
		$start . ' 00:00:00',
		$end,
		$per_page,
		$offset
	);

	$rows = $wpdb->get_results( $sql, ARRAY_A );
	if ( $wpdb->last_error ) {
		return new WP_REST_Response( array( 'error' => $wpdb->last_error ), 200 );
	}

	$out = array();
	foreach ( (array) $rows as $r ) {
		$out[] = array(
			'post_id'  => (int) $r['post_id'],
			'views'    => (int) $r['views'],
			'visitors' => (int) $r['visitors'],
		);
	}

	return new WP_REST_Response( array(
		'rows'   => $out,
		'page'   => $page,
		'source' => $views_table,
		'window' => array( 'start' => $start, 'end' => $end ),
	), 200 );
}
