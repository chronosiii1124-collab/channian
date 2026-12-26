"""Import contracts, using a temporary library and a stubbed CLI."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sandbox = tempfile.TemporaryDirectory()
unittest.addModuleCleanup(sandbox.cleanup)
with patch.dict(os.environ, CHANNIAN_DATA_DIR=sandbox.name):
    import resolver_server as app


VIDEO = '1' * 18
OTHER = '2' * 18


def entry(rid):
    return {'ItemInfo': {'BaseInfo': {'Id': rid, 'Desc': '春日出游'}},
            'RelatedUserInfo': {'u': {'BaseInfo': {'Nickname': '示例作者'}}}}


def response(items, cursor=''):
    return {'err_no': 0, 'data': {'Items': items, 'Cursor': cursor, 'HasMore': bool(cursor)}}


def save(source='聊天分享', **fields):
    return app.douyin_favorites({'action': 'save_item', 'source': source, **fields})


class ImportTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.store = app.storage_db.ChannianStore(Path(directory) / 'test.db')
        self.enterContext(patch.object(app, 'STORE', self.store))
        self.enterContext(patch.object(app, 'CHROME', None))
        self.enterContext(patch.object(app, 'VISION', Path(directory) / 'no-vision'))
        self.cli = self.enterContext(patch.object(app, 'douyin_cli'))
        for obj, key in ((app.urllib.request, 'urlopen'), (app.RESOLVER, 'resolve'),
                         (app.RESOLVER, 'sample_food_frames'), (app, 'enrich_favorite_record')):
            self.enterContext(patch.object(obj, key, side_effect=AssertionError(key)))

    def test_list_page_preserves_existing_and_checkpoint(self):
        save('抖音收藏', id=VIDEO)
        state = {'newestVideoId': VIDEO}
        self.store.set_setting('douyin_sync_state', state)
        self.cli.return_value = response([entry(VIDEO), entry(OTHER), entry(VIDEO), None], 80)
        page = app.douyin_favorites({'action': 'list_page', 'count': 4, 'cursor': '99'})
        self.cli.assert_called_once_with('user', 'favorites', '--count', '4', '--max-time', '99')
        self.assertEqual((page['total'], page['cursor']), (2, '80'))
        self.assertEqual([(i['id'], i['existing']) for i in page['items']], [(VIDEO, True), (OTHER, False)])
        self.assertEqual(page['items'][1]['author'], '示例作者')
        self.assertEqual(self.store.get_setting('douyin_sync_state'), state)
        self.assertEqual(len(self.store.get_snapshot()['records']), 1)

    def test_empty_page_can_have_more(self):
        self.cli.return_value = response([], '30')
        page = app.douyin_favorites({'action': 'list_page', 'count': 1})
        self.cli.assert_called_once_with('user', 'favorites', '--count', '1')
        self.assertEqual(page, {'items': [], 'cursor': '30', 'total': 0})
        self.cli.return_value = response([entry(VIDEO)])
        result = app.douyin_favorites({'action': 'list_page', 'count': 30, 'cursor': '30'})
        self.assertEqual(result['cursor'], '')

    def test_bad_limits_and_cursors_never_call_cli(self):
        for count in (None, -1, 0, 31, 1.0, '10', True):
            with self.subTest(count=count), self.assertRaises(ValueError):
                app.douyin_favorites({'action': 'list_page', 'count': count})
        for cursor in ('-1', '1.5', ' 80 ', 'foo', str(2**63), True):
            with self.subTest(cursor=cursor), self.assertRaises(ValueError):
                app.douyin_favorites({'action': 'list_page', 'count': 10, 'cursor': cursor})
        self.cli.assert_not_called()

    def test_cli_error_is_not_an_empty_library(self):
        self.cli.return_value = {'err_no': 1, 'data': {'Items': []}}
        with self.assertRaises(RuntimeError):
            app.douyin_favorites({'action': 'list_page', 'count': 3})

    def test_bad_page_does_not_report_end_of_collection(self):
        for page in (response([], '100'), response([], 'bad'), response([entry(VIDEO), entry(OTHER)])):
            self.cli.return_value = page
            with self.assertRaises(RuntimeError):
                app.douyin_favorites({'action': 'list_page', 'count': 1, 'cursor': '100'})

    def test_fast_import_preserves_metadata_and_merges_sources(self):
        saved = save('抖音收藏', id=VIDEO, title='杭州旅行教程', author='示例',
                     coverUrl='https://cdn.douyinpic.com/cover.jpg')
        self.assertEqual(saved['outcome'], 'added')
        record = saved['record']
        self.assertEqual(record['analysis']['destination'], 'pending')
        self.assertEqual(record['city'], '杭州')
        self.assertTrue(record['unread'])
        self.store.patch_record(VIDEO, {'unread': False, 'place': '手工修正'})
        save('抖音收藏', id=OTHER, title='另一条')
        merged = save(url=f'https://www.iesdouyin.com/share/video/{VIDEO}/', title='聊天内容')
        self.assertEqual(merged['outcome'], 'merged')
        self.assertEqual(merged['record']['sources'], ['抖音收藏', '聊天分享'])
        self.assertEqual(merged['record']['place'], '手工修正')
        self.assertFalse(merged['record']['unread'])
        self.assertEqual(save(url=f'https://www.douyin.com/?modal_id={VIDEO}')['outcome'], 'existing')
        self.assertEqual([r['id'] for r in self.store.get_snapshot()['records']], [OTHER, VIDEO])
        self.cli.assert_not_called()

    def test_chat_first_and_deleted_records(self):
        save(url=f'https://www.douyin.com/video/{VIDEO}?foo=1', title='抖音分享')
        merged = save('抖音收藏', id=VIDEO, title='实际标题', author='示例作者')
        self.assertEqual(merged['outcome'], 'merged')
        self.assertEqual(merged['record']['title'], '实际标题')
        self.assertEqual(merged['record']['author'], '示例作者')
        for action in ('trash', 'purge'):
            self.store.trash_action(action, [VIDEO])
            self.assertEqual(save('抖音收藏', id=VIDEO), {'outcome': 'deleted'})
            self.assertEqual(save(url=f'https://www.douyin.com/video/{VIDEO}'), {'outcome': 'deleted'})
            self.assertEqual(app.douyin_favorites({'action': 'analyze', 'id': VIDEO}), {'outcome': 'deleted'})
            self.assertEqual(self.store.get_snapshot()['records'], [])

    def test_food_sync_can_merge_earlier_chat_without_reclassifying(self):
        save(url=f'https://www.douyin.com/video/{VIDEO}', title='我标记的菜单')
        analysis = {'destination': 'recipe', 'reason': '用户确认'}
        self.store.patch_record(VIDEO, {'kind': 'recipe', 'analysis': analysis, 'unread': False})
        save('抖音收藏', id=OTHER)
        self.cli.return_value = response([entry(VIDEO), entry(OTHER)])
        with patch.object(app, 'CHROME', 'fake-chrome'), patch.object(app.os, 'access', return_value=True), \
                patch.object(app, 'PENDING_BATCH', {}):
            batch = app.douyin_favorites({'action': 'sync'})
            self.assertEqual(batch['existingSkipped'], 1)
            self.assertEqual([i['id'] for i in batch['items']], [VIDEO])
            self.assertTrue(batch['items'][0]['existing'])
            merged = app.douyin_favorites({'action': 'analyze', **batch['items'][0]})
            self.assertEqual(merged['outcome'], 'merged')
            record = merged['record']
            self.assertEqual(record['sources'], ['聊天分享', '抖音收藏'])
            self.assertEqual(record['title'], '我标记的菜单')
            self.assertEqual(record['analysis'], analysis)
            self.assertEqual(record['kind'], 'recipe')
            self.assertFalse(record['unread'])
            self.assertEqual(app.douyin_favorites({'action': 'sync'})['items'], [])

    def test_text_and_short_links_deduplicate_across_restart(self):
        first = save(title='试试 米线')
        link = save(url='https://v.douyin.com/AbC/?extra=1#more')['record']
        self.assertEqual(link['url'], 'https://v.douyin.com/AbC/')
        with patch.object(app, 'STORE', app.storage_db.ChannianStore(self.store.db_path)):
            self.assertEqual(save(title='试试  米线')['record']['id'], first['record']['id'])
            self.assertEqual(save(url='http://V.douyin.com/AbC')['outcome'], 'existing')
            self.assertEqual(save(url='https://v.douyin.com/abc/')['outcome'], 'added')
            self.assertEqual(save(url='https://xhslink.com/AbC')['outcome'], 'added')
        self.cli.assert_not_called()

    def test_unsafe_input_cannot_be_imported(self):
        for url in ('javascript:alert(0)', 'file:///tmp/test', 'https://douyin.com.example.net/video/1',
                    'https://localhost@douyin.com/video/1', 'https://127.0.0.1/'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                save(url=url)
        for fields in ({}, {'title': {}}, {'source': '抖音收藏', 'id': '123'}, {'source': '其他', 'title': 'test'}):
            with self.assertRaises(ValueError):
                save(**fields)
        self.assertEqual(self.store.get_snapshot()['records'], [])


if __name__ == '__main__':
    unittest.main()
