export type SupportedLocale = 'en' | 'de';

export type TranslationParams = Record<string, string | number>;

export interface TranslationDictionary {
  // Common
  'common.appName': string;
  'common.backoffice': string;
  'common.close': string;
  'common.cancel': string;
  'common.save': string;
  'common.create': string;
  'common.update': string;
  'common.delete': string;
  'common.edit': string;
  'common.new': string;
  'common.loading': string;
  'common.noEntries': string;
  'common.allLoaded': string;
  'common.loadMore': string;
  'common.errorPrefix': string;
  'common.actions': string;
  'common.none': string;
  'common.yes': string;
  'common.no': string;

  // Sale statuses & artwork kinds
  'saleStatus.for_sale': string;
  'saleStatus.not_for_sale': string;
  'saleStatus.reserved': string;
  'saleStatus.sold': string;
  'artworkKind.painting': string;
  'artworkKind.sculpture': string;
  'exhibitionStatus.draft': string;
  'exhibitionStatus.scheduled': string;
  'exhibitionStatus.published': string;
  'exhibitionStatus.archived': string;

  // Viewer directory ("/")
  'viewer.kicker': string;
  'viewer.directoryTitle': string;
  'viewer.directorySubtitle': string;
  'viewer.noExhibitions': string;
  'viewer.exhibitionNotFound': string;
  'viewer.enterExhibition': string;
  'viewer.newsletterTitle': string;
  'viewer.newsletterSubtitle': string;
  'viewer.newsletterEmailLabel': string;
  'viewer.newsletterEmailPlaceholder': string;
  'viewer.newsletterEmailError': string;
  'viewer.newsletterSubmit': string;
  'viewer.newsletterSuccess': string;
  'viewer.newsletterFailed': string;
  'viewer.newsletterOffline': string;

  // Viewer 3D HUD & controls
  'viewer.backToDirectory': string;
  'viewer.controlsHint': string;
  'viewer.tourPrev': string;
  'viewer.tourNext': string;
  'viewer.startVr': string;
  'viewer.vrUnavailable': string;

  // Viewer artwork modal
  'viewer.modalOrbitHint': string;
  'viewer.metaMedium': string;
  'viewer.metaWorkNumber': string;
  'viewer.metaDimensions': string;
  'viewer.metaEdition': string;
  'viewer.metaFrame': string;
  'viewer.metaPriceStatus': string;
  'viewer.artistSectionTitle': string;
  'viewer.artistWebsite': string;
  'viewer.priceOnRequest': string;
  'viewer.buyExternal': string;
  'viewer.sendInquiry': string;
  'viewer.inquiryHeading': string;
  'viewer.inquiryNameLabel': string;
  'viewer.inquiryNameError': string;
  'viewer.inquiryEmailLabel': string;
  'viewer.inquiryEmailHint': string;
  'viewer.inquiryEmailError': string;
  'viewer.inquiryMessageLabel': string;
  'viewer.inquiryMessageError': string;
  'viewer.inquiryDefaultMessage': string;
  'viewer.inquirySubmit': string;
  'viewer.inquirySuccess': string;
  'viewer.inquiryFailed': string;
  'viewer.inquiryOffline': string;

  // Backoffice login & navigation
  'backoffice.title': string;
  'backoffice.loginSubtitle': string;
  'backoffice.emailLabel': string;
  'backoffice.emailError': string;
  'backoffice.passwordLabel': string;
  'backoffice.passwordError': string;
  'backoffice.loginButton': string;
  'backoffice.loginFailed': string;
  'backoffice.openGallery': string;
  'backoffice.logout': string;
  'backoffice.connectionErrorTitle': string;
  'backoffice.connectionErrorBody': string;
  'backoffice.editingBanner': string;
  'backoffice.cancelEdit': string;

  // Backoffice nav sections
  'backoffice.nav.exhibitions': string;
  'backoffice.nav.galleries': string;
  'backoffice.nav.artists': string;
  'backoffice.nav.artworks': string;
  'backoffice.nav.frames': string;
  'backoffice.nav.pedestals': string;
  'backoffice.nav.decorations': string;
  'backoffice.nav.inquiries': string;
  'backoffice.nav.subscribers': string;

  // Backoffice form headings & fields
  'backoffice.galleries.formCreate': string;
  'backoffice.galleries.formEdit': string;
  'backoffice.galleries.listTitle': string;
  'backoffice.galleries.widthMeters': string;
  'backoffice.galleries.depthMeters': string;
  'backoffice.galleries.heightMeters': string;
  'backoffice.galleries.wallColor': string;
  'backoffice.galleries.floorColor': string;
  'backoffice.galleries.lightingPreset': string;
  'backoffice.galleries.lightingWarm': string;
  'backoffice.galleries.lightingDaylight': string;
  'backoffice.galleries.lightingDramatic': string;
  'backoffice.galleries.lightingBrightWhite': string;
  'backoffice.galleries.layoutSection': string;
  'backoffice.galleries.layoutType': string;
  'backoffice.galleries.layoutSingleHall': string;
  'backoffice.galleries.layoutEnfilade': string;
  'backoffice.galleries.layoutCorridorWings': string;
  'backoffice.galleries.layoutCourtyardLoop': string;
  'backoffice.galleries.layoutAngledLoop': string;
  'backoffice.galleries.roomCount': string;
  'backoffice.galleries.corridorsBetweenRooms': string;
  'backoffice.galleries.corridorWidthMeters': string;
  'backoffice.galleries.corridorLengthMeters': string;
  'backoffice.galleries.portalWidthMeters': string;
  'backoffice.galleries.wallThicknessMeters': string;
  'backoffice.galleries.partitionWalls': string;
  'backoffice.galleries.architectureSection': string;
  'backoffice.galleries.ceilingStyle': string;
  'backoffice.galleries.ceilingFlat': string;
  'backoffice.galleries.ceilingSkylightBeams': string;
  'backoffice.galleries.ceilingCoffered': string;
  'backoffice.galleries.skirtingHeightCm': string;
  'backoffice.galleries.skirtingColor': string;
  'backoffice.galleries.trackRailsEnabled': string;
  'backoffice.galleries.lightingSection': string;
  'backoffice.galleries.spotColorTempKelvin': string;
  'backoffice.galleries.spotIntensity': string;
  'backoffice.galleries.ambientIntensity': string;
  'backoffice.galleries.shadowsEnabled': string;
  'backoffice.galleries.bloomEnabled': string;
  'backoffice.galleries.floorSection': string;
  'backoffice.galleries.floorPreset': string;
  'backoffice.galleries.floorPresetWhiteResin': string;
  'backoffice.galleries.floorPresetCharcoalTiles': string;
  'backoffice.galleries.floorPresetConcrete': string;
  'backoffice.galleries.floorPresetOak': string;
  'backoffice.galleries.floorPresetCustom': string;
  'backoffice.galleries.floorTextureFile': string;
  'backoffice.galleries.floorUScale': string;
  'backoffice.galleries.floorVScale': string;
  'backoffice.galleries.floorRotationDeg': string;
  'backoffice.galleries.floorRoughness': string;
  'backoffice.galleries.floorClearCoat': string;
  'backoffice.galleries.floorRefraction': string;
  'backoffice.galleries.floorIor': string;
  'backoffice.galleries.decorationsSection': string;
  'backoffice.galleries.decorationCount': string;
  'backoffice.galleries.noDecorationsConfigured': string;
  'backoffice.galleries.modelFile': string;

  'backoffice.decorations.formCreate': string;
  'backoffice.decorations.formEdit': string;
  'backoffice.decorations.listTitle': string;
  'backoffice.decorations.type': string;
  'backoffice.decorations.typeGltf': string;
  'backoffice.decorations.typeProcedural': string;
  'backoffice.decorations.proceduralKind': string;
  'backoffice.decorations.kindBench': string;
  'backoffice.decorations.kindPlantPot': string;
  'backoffice.decorations.kindInfoKiosk': string;
  'backoffice.decorations.modelFile': string;
  'backoffice.decorations.scale': string;
  'backoffice.decorations.alignX': string;
  'backoffice.decorations.alignZ': string;
  'backoffice.decorations.rotationYDeg': string;
  'backoffice.decorations.alignLeft': string;
  'backoffice.decorations.alignCenter': string;
  'backoffice.decorations.alignRight': string;
  'backoffice.decorations.alignTop': string;
  'backoffice.decorations.alignBottom': string;
  'backoffice.decorations.previewTitle': string;

  'backoffice.frames.formCreate': string;
  'backoffice.frames.formEdit': string;
  'backoffice.frames.listTitle': string;
  'backoffice.frames.profileShape': string;
  'backoffice.frames.shapeBeveled': string;
  'backoffice.frames.shapeShadowGap': string;
  'backoffice.frames.shapeFlat': string;
  'backoffice.frames.shapeOrnate': string;
  'backoffice.frames.profileWidthCm': string;
  'backoffice.frames.profileDepthCm': string;
  'backoffice.frames.matboardWidthCm': string;
  'backoffice.frames.frameColor': string;
  'backoffice.frames.matboardColor': string;
  'backoffice.frames.hasGlass': string;

  'backoffice.pedestals.formCreate': string;
  'backoffice.pedestals.formEdit': string;
  'backoffice.pedestals.listTitle': string;
  'backoffice.pedestals.shape': string;
  'backoffice.pedestals.shapeBox': string;
  'backoffice.pedestals.shapeCylinder': string;
  'backoffice.pedestals.widthCm': string;
  'backoffice.pedestals.depthCm': string;
  'backoffice.pedestals.heightCm': string;
  'backoffice.pedestals.color': string;

  'backoffice.artists.formCreate': string;
  'backoffice.artists.formEdit': string;
  'backoffice.artists.listTitle': string;
  'backoffice.artists.location': string;
  'backoffice.artists.shortBio': string;
  'backoffice.artists.avatarFile': string;
  'backoffice.artists.website': string;
  'backoffice.artists.externalId': string;

  'backoffice.artworks.formCreate': string;
  'backoffice.artworks.formEdit': string;
  'backoffice.artworks.listTitle': string;
  'backoffice.artworks.filterArtist': string;
  'backoffice.artworks.allArtists': string;
  'backoffice.artworks.artist': string;
  'backoffice.artworks.kind': string;
  'backoffice.artworks.defaultFrame': string;
  'backoffice.artworks.defaultPedestal': string;
  'backoffice.artworks.noFrame': string;
  'backoffice.artworks.noPedestal': string;
  'backoffice.artworks.widthCm': string;
  'backoffice.artworks.heightCm': string;
  'backoffice.artworks.depthCm': string;
  'backoffice.artworks.canvasColor': string;
  'backoffice.artworks.medium': string;
  'backoffice.artworks.mediumPlaceholder': string;
  'backoffice.artworks.workNumber': string;
  'backoffice.artworks.editionSize': string;
  'backoffice.artworks.placedBadge': string;
  'backoffice.artworks.notPlacedBadge': string;
  'backoffice.artworks.saleStatus': string;
  'backoffice.artworks.priceEur': string;
  'backoffice.artworks.externalBuyUrl': string;
  'backoffice.artworks.assetFile': string;
  'backoffice.artworks.assetFileOptionalOnEdit': string;
  'backoffice.artworks.description': string;
  'backoffice.artworks.previewTitle': string;
  'backoffice.artworks.preview3dBadge': string;
  'backoffice.artworks.previewNoImage': string;
  'backoffice.artworks.likes': string;

  'backoffice.exhibitions.formCreate': string;
  'backoffice.exhibitions.formEdit': string;
  'backoffice.exhibitions.listTitle': string;
  'backoffice.exhibitions.gallery': string;
  'backoffice.exhibitions.status': string;
  'backoffice.exhibitions.primaryColor': string;
  'backoffice.exhibitions.accentColor': string;
  'backoffice.exhibitions.headingFont': string;
  'backoffice.exhibitions.posterFile': string;
  'backoffice.exhibitions.description': string;
  'backoffice.exhibitions.placeIn3d': string;

  'backoffice.inquiries.listTitle': string;
  'backoffice.inquiries.formEdit': string;
  'backoffice.inquiries.internalNotes': string;
  'backoffice.subscribers.listTitle': string;

  // Backoffice 3D Placement Editor
  'backoffice.editor.back': string;
  'backoffice.editor.heading': string;
  'backoffice.editor.selectArtist': string;
  'backoffice.editor.selectArtwork': string;
  'backoffice.editor.noArtworksForArtist': string;
  'backoffice.editor.clearArtwork': string;
  'backoffice.editor.clearedStatus': string;
  'backoffice.editor.selectDecoration': string;
  'backoffice.editor.modeArtworks': string;
  'backoffice.editor.modeDecorations': string;
  'backoffice.editor.noDecorations': string;
  'backoffice.editor.decorationPlacedStatus': string;
  'backoffice.editor.decorationRemovedStatus': string;
  'backoffice.editor.hint': string;
  'backoffice.editor.noArtworks': string;
  'backoffice.editor.placedStatus': string;
  'backoffice.editor.removedStatus': string;
  'backoffice.editor.removeError': string;
  'backoffice.editor.placeError': string;
  'backoffice.editor.editionLimitReached': string;
  'backoffice.editor.loadError': string;
  'backoffice.editor.placedTag': string;

  // Medium presets
  'mediumPreset.oil': string;
  'mediumPreset.etching': string;
  'mediumPreset.acrylic': string;
  'mediumPreset.watercolor': string;
  'mediumPreset.charcoal': string;
  'mediumPreset.photography': string;
  'mediumPreset.lithograph': string;
  'mediumPreset.bronze': string;
  'mediumPreset.marble': string;
  'mediumPreset.mixedMedia': string;

  // Table columns
  'columns.preview': string;
  'columns.placed': string;
  'columns.medium': string;
  'columns.workNumber': string;
  'columns.editionSize': string;
  'columns.name': string;
  'columns.title': string;
  'columns.slug': string;
  'columns.modelType': string;
  'columns.profileShape': string;
  'columns.profileWidthCm': string;
  'columns.matboardWidthCm': string;
  'columns.shape': string;
  'columns.widthCm': string;
  'columns.heightCm': string;
  'columns.scale': string;
  'columns.alignX': string;
  'columns.alignZ': string;
  'columns.location': string;
  'columns.kind': string;
  'columns.saleStatus': string;
  'columns.status': string;
  'columns.visitorName': string;
  'columns.visitorEmail': string;
  'columns.type': string;
  'columns.message': string;
  'columns.email': string;
  'columns.createdAt': string;

  // Email templates
  'email.newsletterConfirmSubject': string;
  'email.newsletterConfirmBody': string;
  'email.inquiryNotificationSubject': string;
  'email.inquiryNotificationBody': string;
}

export type TranslationKey = keyof TranslationDictionary;
