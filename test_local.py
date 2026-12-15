"""Offline smoke tests. Use only a temporary DB and a simulated CLI."""
import os
import tempfile
import unittest
from unittest.mock import patch

sandbox = tempfile.TemporaryDirectory()
unittest.addModuleCleanup(sandbox.cleanup)
os.environ['CHANNIAN_DATA_DIR'] = sandbox.name

import resolver_server as app


class LocalTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        app.STORE = app.storage_db.ChannianStore(os.path.join(self.tmp.name, 'test.db'))
        app.PENDING_BATCH.clear()

    def test_empty_order_and_duplicates(self):
        self.assertEqual(app.STORE.get_snapshot()['records'], [])
        for rid in ('old', 'new', 'old'):
            app.STORE.upsert_record({'id': rid, 'title': rid}, skip_existing=True)
        records = app.STORE.get_snapshot()['records']
        self.assertEqual([r['id'] for r in records], ['new', 'old'])
        self.assertTrue(records[0]['unread'])
        app.STORE.patch_record('new', {'unread': False})
        self.assertFalse(app.STORE.get_snapshot()['records'][0]['unread'])

    @patch.object(app, 'douyin_cli')
    def test_authorization(self, cli):
        cli.side_effect = [{'status': 'pending', 'qr_image_path': 'public/icon-192.png'},
                           {'status': 'pending'}, {'status': 'success'}]
        qr = app.douyin_favorites({'action': 'authorize'})
        self.assertTrue(qr['qr'].startswith('data:image/png;base64,'))
        cli.assert_called_with('auth', 'login', '--begin')
        self.assertEqual(app.douyin_favorites({'action': 'complete'}), {'pending': True})
        self.assertEqual(app.douyin_favorites({'action': 'complete'}), {'authorized': True})
        cli.assert_called_with('auth', 'login', '--complete')

    @patch.object(app, 'CHROME', 'fake-chrome')
    @patch.object(app.os, 'access', return_value=True)
    @patch.object(app, 'douyin_cli')
    def test_retry_and_finish(self, cli, access):
        rid = '1' * 18
        cli.return_value = {'err_no': 0, 'data': {'Items': [
            {'ItemInfo': {'BaseInfo': {'Id': rid, 'Desc': '今天的风景'}}}
        ]}}
        first = app.douyin_favorites({'action': 'sync'})
        self.assertEqual(app.favorite_screening_route(first['items'][0]['title']), 'frames')
        again = app.douyin_favorites({'action': 'sync'})
        self.assertEqual(first['items'], again['items'])
        with self.assertRaises(ValueError):
            app.douyin_favorites({'action': 'finish', 'batchId': first['batchId']})
        app.douyin_favorites({'action': 'finish', 'batchId': again['batchId']})
        self.assertEqual(app.douyin_favorites({'action': 'sync'})['items'], [])


if __name__ == '__main__':
    unittest.main()
