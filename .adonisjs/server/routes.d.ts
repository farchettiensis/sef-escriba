import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'local_files.upload': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'local_files.read': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'dev_login.show': { paramsTuple?: []; params?: {} }
    'dev_login.create': { paramsTuple?: []; params?: {} }
    'dev_login.sign_in': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'auth.sign_out': { paramsTuple?: []; params?: {} }
    'messages.index': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'profile.update': { paramsTuple?: []; params?: {} }
    'messages.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.audio': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.original': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.txt': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.docx': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.srt': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.rename': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.remove': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.show': { paramsTuple?: []; params?: {} }
    'uploads.store': { paramsTuple?: []; params?: {} }
    'uploads.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.retry': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.take': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.save': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.discard': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.conclude': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.reopen': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.versions': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.version': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'numero': ParamValue} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin_invitations.store': { paramsTuple?: []; params?: {} }
    'admin_invitations.revoke': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_invitations.reissue': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.trash': { paramsTuple?: []; params?: {} }
    'message_management.restore': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.purge': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
    'admin_users.update_role': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.disable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.enable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.remove_data': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  GET: {
    'local_files.read': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'dev_login.show': { paramsTuple?: []; params?: {} }
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'messages.index': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'messages.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.audio': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.original': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.txt': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.docx': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.srt': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.show': { paramsTuple?: []; params?: {} }
    'review.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.versions': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.version': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'numero': ParamValue} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'message_management.trash': { paramsTuple?: []; params?: {} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'local_files.read': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'dev_login.show': { paramsTuple?: []; params?: {} }
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'messages.index': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'messages.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.audio': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.original': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.txt': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.docx': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'exports.srt': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.show': { paramsTuple?: []; params?: {} }
    'review.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.versions': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.version': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'numero': ParamValue} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'message_management.trash': { paramsTuple?: []; params?: {} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
  }
  PUT: {
    'local_files.upload': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
  }
  POST: {
    'dev_login.create': { paramsTuple?: []; params?: {} }
    'dev_login.sign_in': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'auth.sign_out': { paramsTuple?: []; params?: {} }
    'profile.update': { paramsTuple?: []; params?: {} }
    'message_management.rename': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.remove': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.store': { paramsTuple?: []; params?: {} }
    'uploads.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.retry': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.take': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.save': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.discard': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.conclude': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.reopen': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_invitations.store': { paramsTuple?: []; params?: {} }
    'admin_invitations.revoke': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_invitations.reissue': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.restore': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'message_management.purge': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.update_role': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.disable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.enable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.remove_data': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}