// The Quick Look preview extension: hands the file to the shared reader and
// gives Quick Look the HTML it returns.

#import <Foundation/Foundation.h>
#import <Quartz/Quartz.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

extern uint8_t *opendraft_preview_html(const uint8_t *bytes, size_t length, size_t *html_length);
extern void opendraft_preview_free(uint8_t *html, size_t length);

@interface PreviewProvider : QLPreviewProvider <QLPreviewingController>
@end

@implementation PreviewProvider

- (void)providePreviewForFileRequest:(QLFilePreviewRequest *)request
                   completionHandler:(void (^)(QLPreviewReply *_Nullable, NSError *_Nullable))handler {
    NSError *error = nil;
    NSData *file = [NSData dataWithContentsOfURL:request.fileURL options:NSDataReadingMappedIfSafe error:&error];
    if (!file) {
        handler(nil, error);
        return;
    }
    size_t length = 0;
    uint8_t *bytes = opendraft_preview_html(file.bytes, file.length, &length);
    if (!bytes) {
        handler(nil, [NSError errorWithDomain:NSCocoaErrorDomain
                                         code:NSFileReadCorruptFileError
                                     userInfo:@{NSURLErrorKey : request.fileURL}]);
        return;
    }
    NSData *html = [NSData dataWithBytes:bytes length:length];
    opendraft_preview_free(bytes, length);

    QLPreviewReply *reply =
        [[QLPreviewReply alloc] initWithDataOfContentType:UTTypeHTML
                                              contentSize:CGSizeMake(720, 900)
                                        dataCreationBlock:^NSData *(QLPreviewReply *_, NSError **__) {
                                            return html;
                                        }];
    reply.stringEncoding = NSUTF8StringEncoding;
    handler(reply, nil);
}

@end
